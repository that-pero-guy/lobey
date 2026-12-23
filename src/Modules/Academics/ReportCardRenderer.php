<?php
declare(strict_types=1);

namespace Lobey\Modules\Academics;

use Lobey\Database\Phase7Migrator;
use Lobey\Database\TenantDB;
use PDO;
use PDOException;

/**
 * Server-side A4 Print-Ready Report Card & Class Broadsheet Engine.
 * Supports single student report card, bulk class report cards, and class broadsheet matrix.
 */
class ReportCardRenderer {
    private TenantDB $tenantDb;
    private array $tenant;

    public function __construct(TenantDB $tenantDb, array $tenant) {
        $this->tenantDb = $tenantDb;
        $this->tenant = $tenant;
    }

    public function renderHtml(string $mode, string $classArmId, string $academicYear, string $termLabel, ?string $studentId = null): string {
        $pdo = $this->tenantDb->getPdo();
        $tid = $this->tenantDb->getTenantId();

        $branding = json_decode((string)($this->tenant['document_branding_json'] ?? '{}'), true) ?: [];
        $customAcademic = json_decode((string)($this->tenant['custom_academic_config'] ?? '{}'), true) ?: [];
        $defaultAssessments = json_decode((string)($this->tenant['assessment_schema'] ?? '{}'), true) ?: [];
        $columns = !empty($customAcademic['columns'])
            ? $customAcademic['columns']
            : ($defaultAssessments['columns'] ?? [
                ['key' => 'ca1', 'label' => '1st CA', 'max' => 20],
                ['key' => 'ca2', 'label' => '2nd CA', 'max' => 20],
                ['key' => 'exam', 'label' => 'Exam', 'max' => 60],
            ]);
        $gradingScale = !empty($customAcademic['grading_scale']) && is_array($customAcademic['grading_scale'])
            ? $customAcademic['grading_scale']
            : (json_decode((string)($this->tenant['grading_scale'] ?? '[]'), true) ?: []);

        $armStmt = $pdo->prepare("SELECT * FROM class_arms WHERE id = :cid AND tenant_id = :tid AND is_deleted = 0 LIMIT 1");
        $armStmt->execute([':cid' => $classArmId, ':tid' => $tid]);
        $arm = $armStmt->fetch(PDO::FETCH_ASSOC);
        $classLabel = $arm ? ($arm['level_name'] . ' ' . $arm['arm_label']) : 'Class';

        $stuStmt = $pdo->prepare("
            SELECT * FROM students
            WHERE tenant_id = :tid AND class_arm_id = :cid AND is_deleted = 0 AND status = 'active'
            ORDER BY last_name ASC, first_name ASC
        ");
        $stuStmt->execute([':tid' => $tid, ':cid' => $classArmId]);
        $students = $stuStmt->fetchAll(PDO::FETCH_ASSOC);

        $subStmt = $pdo->prepare("SELECT * FROM subjects WHERE tenant_id = :tid AND is_deleted = 0 ORDER BY name ASC");
        $subStmt->execute([':tid' => $tid]);
        $subjects = $subStmt->fetchAll(PDO::FETCH_ASSOC);
        $subjectMap = [];
        foreach ($subjects as $s) {
            $subjectMap[$s['id']] = $s;
        }

        $assStmt = $pdo->prepare("
            SELECT * FROM assessments
            WHERE tenant_id = :tid AND class_arm_id = :cid AND academic_year = :yr AND term_label = :term AND is_deleted = 0
        ");
        $assStmt->execute([':tid' => $tid, ':cid' => $classArmId, ':yr' => $academicYear, ':term' => $termLabel]);
        $assessments = $assStmt->fetchAll(PDO::FETCH_ASSOC);

        $attStmt = $pdo->prepare("
            SELECT student_id, status FROM attendance_logs
            WHERE tenant_id = :tid AND class_arm_id = :cid AND is_deleted = 0
        ");
        $attStmt->execute([':tid' => $tid, ':cid' => $classArmId]);
        $attendanceRows = $attStmt->fetchAll(PDO::FETCH_ASSOC);

        $remarksByStudent = [];
        try {
            $remStmt = $pdo->prepare("
                SELECT student_id, teacher_remark, principal_remark FROM report_card_remarks
                WHERE tenant_id = :tid AND academic_year = :yr AND term_label = :term AND is_deleted = 0
            ");
            $remStmt->execute([':tid' => $tid, ':yr' => $academicYear, ':term' => $termLabel]);
            foreach ($remStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $remarksByStudent[$r['student_id']] = $r;
            }
        } catch (PDOException) {
            Phase7Migrator::ensure($pdo);
        }

        // Index assessments by subject and student
        $bySubjectScores = [];
        $byStudentSubject = [];
        $gradedSubjectIds = [];
        foreach ($assessments as $a) {
            $sid = $a['student_id'];
            $subId = $a['subject_id'];
            $total = (float)$a['total_score'];
            $bySubjectScores[$subId][$sid] = $total;
            $byStudentSubject[$sid][$subId] = $a;
            $gradedSubjectIds[$subId] = true;
        }

        // Per-subject stats: avg, highest, lowest, subject positions
        $subjectStats = [];
        foreach ($bySubjectScores as $subId => $scoreMap) {
            $vals = array_values($scoreMap);
            $count = count($vals);
            $avg = $count > 0 ? array_sum($vals) / $count : 0.0;
            $highest = $count > 0 ? max($vals) : 0.0;
            $lowest = $count > 0 ? min($vals) : 0.0;

            arsort($scoreMap);
            $positions = [];
            $rank = 0;
            $idx = 0;
            $prev = null;
            foreach ($scoreMap as $sid => $sc) {
                $idx++;
                if ($prev === null || abs($sc - $prev) > 0.001) {
                    $rank = $idx;
                    $prev = $sc;
                }
                $positions[$sid] = $rank;
            }

            $subjectStats[$subId] = [
                'avg'       => $avg,
                'highest'   => $highest,
                'lowest'    => $lowest,
                'positions' => $positions,
            ];
        }

        // Attendance counts per student
        $attCounts = [];
        foreach ($attendanceRows as $ar) {
            $sid = $ar['student_id'];
            if (!isset($attCounts[$sid])) {
                $attCounts[$sid] = ['present' => 0, 'absent' => 0, 'late' => 0];
            }
            if ($ar['status'] === 'present' || $ar['status'] === 'late') {
                $attCounts[$sid]['present']++;
            } elseif ($ar['status'] === 'absent') {
                $attCounts[$sid]['absent']++;
            }
        }

        // Overall averages & rankings
        $computed = [];
        foreach ($students as $stu) {
            $sid = $stu['id'];
            $subRecords = $byStudentSubject[$sid] ?? [];
            $rows = [];
            $sum = 0.0;
            foreach ($subRecords as $subId => $rec) {
                $scores = json_decode((string)($rec['scores_json'] ?? '{}'), true) ?: [];
                $tot = (float)$rec['total_score'];
                $g = $this->computeGrade($tot, $gradingScale);
                $st = $subjectStats[$subId] ?? ['avg' => 0, 'highest' => 0, 'lowest' => 0, 'positions' => []];
                $rows[] = [
                    'subject_id'   => $subId,
                    'subject_name' => $subjectMap[$subId]['name'] ?? 'Subject',
                    'scores'       => $scores,
                    'total'        => $tot,
                    'class_avg'    => $st['avg'],
                    'highest'      => $st['highest'],
                    'lowest'       => $st['lowest'],
                    'position'     => $st['positions'][$sid] ?? null,
                    'grade'        => $g['grade'],
                    'remark'       => $g['remark'],
                ];
                $sum += $tot;
            }
            usort($rows, static fn($a, $b) => strcmp($a['subject_name'], $b['subject_name']));
            $avg = count($rows) > 0 ? $sum / count($rows) : 0.0;
            $computed[$sid] = [
                'student'          => $stu,
                'rows'             => $rows,
                'total_points'     => $sum,
                'average'          => $avg,
                'overall_grade'    => $this->computeGrade($avg, $gradingScale),
                'att_present'      => $attCounts[$sid]['present'] ?? 0,
                'att_absent'       => $attCounts[$sid]['absent'] ?? 0,
                'teacher_remark'   => $remarksByStudent[$sid]['teacher_remark'] ?? '',
                'principal_remark' => $remarksByStudent[$sid]['principal_remark'] ?? '',
            ];
        }

        // Compute class positions with ties
        $orderedIds = array_keys($computed);
        usort($orderedIds, static fn($a, $b) => $computed[$b]['average'] <=> $computed[$a]['average']);
        $rank = 0;
        $idx = 0;
        $prevAvg = null;
        foreach ($orderedIds as $sid) {
            $idx++;
            if ($prevAvg === null || abs($computed[$sid]['average'] - $prevAvg) > 0.001) {
                $rank = $idx;
                $prevAvg = $computed[$sid]['average'];
            }
            $computed[$sid]['rank'] = $rank;
        }

        $accent = htmlspecialchars((string)($branding['accent_color'] ?? '#111827'), ENT_QUOTES, 'UTF-8');
        $schoolName = htmlspecialchars((string)$this->tenant['school_name'], ENT_QUOTES, 'UTF-8');
        $motto = htmlspecialchars((string)($branding['motto'] ?? ''), ENT_QUOTES, 'UTF-8');
        $contactParts = array_filter([
            $branding['address'] ?? '',
            $branding['phone'] ?? '',
            $branding['email'] ?? '',
        ]);
        $contactLine = htmlspecialchars(implode(' | ', $contactParts) ?: ((string)($this->tenant['subdomain'] ?? 'school') . '.lobey.app'), ENT_QUOTES, 'UTF-8');
        $logoUrl = (string)($branding['logo_data_url'] ?? '');
        $signatoryName = htmlspecialchars((string)($branding['signatory_name'] ?? 'Authorized Officer'), ENT_QUOTES, 'UTF-8');
        $signatoryTitle = htmlspecialchars((string)($branding['signatory_title'] ?? 'Principal / Head of School'), ENT_QUOTES, 'UTF-8');
        $footerNote = htmlspecialchars((string)($branding['receipt_footer'] ?? 'Official Academic Report Card generated by Lobey OS.'), ENT_QUOTES, 'UTF-8');
        $currCode = htmlspecialchars((string)($this->tenant['curriculum_code'] ?? 'STANDARD'), ENT_QUOTES, 'UTF-8');

        if ($mode === 'broadsheet') {
            $activeSubjects = array_values(array_filter($subjects, static fn($s) => isset($gradedSubjectIds[$s['id']])));
            if (empty($activeSubjects)) {
                $activeSubjects = $subjects;
            }
            return $this->buildBroadsheetDocument(
                $schoolName, $motto, $contactLine, $logoUrl, $accent, $classLabel,
                $academicYear, $termLabel, $activeSubjects, $orderedIds, $computed, $byStudentSubject
            );
        }

        $targetIds = ($mode === 'bulk' || !$studentId)
            ? array_keys($computed)
            : (isset($computed[$studentId]) ? [$studentId] : []);

        $sheetsHtml = '';
        $classSize = count($students);
        foreach ($targetIds as $sid) {
            $d = $computed[$sid];
            $stu = $d['student'];
            $stuName = htmlspecialchars($stu['first_name'] . ' ' . $stu['last_name'], ENT_QUOTES, 'UTF-8');
            $admNo = htmlspecialchars((string)$stu['admission_no'], ENT_QUOTES, 'UTF-8');
            $tRem = htmlspecialchars($d['teacher_remark'] !== '' ? $d['teacher_remark'] : $d['overall_grade']['remark'], ENT_QUOTES, 'UTF-8');
            $pRem = htmlspecialchars($d['principal_remark'] !== '' ? $d['principal_remark'] : 'Keep striving for academic excellence.', ENT_QUOTES, 'UTF-8');

            $colHeaders = '';
            foreach ($columns as $c) {
                $colHeaders .= '<th class="num">' . htmlspecialchars((string)$c['label'], ENT_QUOTES, 'UTF-8') . ' (' . (int)$c['max'] . ')</th>';
            }

            $rowsHtml = '';
            foreach ($d['rows'] as $r) {
                $colCells = '';
                foreach ($columns as $c) {
                    $val = $r['scores'][$c['key']] ?? '-';
                    $colCells .= '<td class="num">' . htmlspecialchars((string)$val, ENT_QUOTES, 'UTF-8') . '</td>';
                }
                $pos = $r['position'] ? $this->ordinal((int)$r['position']) : '-';
                $rowsHtml .= '<tr>'
                    . '<td><strong>' . htmlspecialchars($r['subject_name'], ENT_QUOTES, 'UTF-8') . '</strong></td>'
                    . $colCells
                    . '<td class="num"><strong>' . rtrim(rtrim(number_format($r['total'], 1), '0'), '.') . '</strong></td>'
                    . '<td class="num">' . number_format($r['class_avg'], 1) . '</td>'
                    . '<td class="num">' . rtrim(rtrim(number_format($r['highest'], 1), '0'), '.') . ' / ' . rtrim(rtrim(number_format($r['lowest'], 1), '0'), '.') . '</td>'
                    . '<td class="num">' . $pos . '</td>'
                    . '<td class="num"><strong>' . htmlspecialchars($r['grade'], ENT_QUOTES, 'UTF-8') . '</strong></td>'
                    . '<td>' . htmlspecialchars($r['remark'], ENT_QUOTES, 'UTF-8') . '</td>'
                    . '</tr>';
            }
            if ($rowsHtml === '') {
                $rowsHtml = '<tr><td colspan="' . (count($columns) + 7) . '" style="text-align:center;color:#71717a;padding:18px;">No assessments recorded for this term.</td></tr>';
            }

            $logoTag = $logoUrl !== '' ? '<img src="' . htmlspecialchars($logoUrl, ENT_QUOTES, 'UTF-8') . '" alt="Crest" class="crest" />' : '';
            $mottoTag = $motto !== '' ? '<div class="motto">"' . $motto . '"</div>' : '';

            $safeYear = htmlspecialchars($academicYear, ENT_QUOTES, 'UTF-8');
            $safeTerm = htmlspecialchars($termLabel, ENT_QUOTES, 'UTF-8');
            $safeClass = htmlspecialchars($classLabel, ENT_QUOTES, 'UTF-8');
            $sheetsHtml .= <<<HTML
<div class="sheet">
    <div class="hdr">
        <div class="hdr-left">
            {$logoTag}
            <div>
                <h1 class="school">{$schoolName}</h1>
                {$mottoTag}
                <div class="meta">{$contactLine}</div>
            </div>
        </div>
        <div class="badge">{$safeYear} &middot; {$safeTerm}</div>
    </div>

    <div class="grid">
        <div><div class="k">Student Name</div><div class="v">{$stuName}</div></div>
        <div><div class="k">Admission No.</div><div class="v mono">{$admNo}</div></div>
        <div><div class="k">Class Arm</div><div class="v">{$safeClass}</div></div>
        <div><div class="k">Class Position</div><div class="v">{$this->ordinal((int)$d['rank'])} of {$classSize}</div></div>
        <div><div class="k">Term Average</div><div class="v">{$this->fmt($d['average'])}% ({$d['overall_grade']['grade']})</div></div>
        <div><div class="k">Subjects Graded</div><div class="v">{$this->countOf($d['rows'])}</div></div>
        <div><div class="k">Attendance</div><div class="v">{$d['att_present']} Present &middot; {$d['att_absent']} Absent</div></div>
        <div><div class="k">Curriculum</div><div class="v">{$currCode}</div></div>
    </div>

    <table>
        <thead>
            <tr>
                <th>Subject</th>
                {$colHeaders}
                <th class="num">Total</th>
                <th class="num">Avg</th>
                <th class="num">High / Low</th>
                <th class="num">Pos</th>
                <th class="num">Grade</th>
                <th>Remark</th>
            </tr>
        </thead>
        <tbody>{$rowsHtml}</tbody>
    </table>

    <div class="remarks-box">
        <div><strong>Class Teacher's Remark:</strong> {$tRem}</div>
        <div><strong>Principal's Remark:</strong> {$pRem}</div>
    </div>

    <div class="sig">
        <div>{$footerNote}</div>
        <div style="text-align:right;white-space:nowrap;">
            <div class="sig-name">{$signatoryName}</div>
            <div>{$signatoryTitle}</div>
        </div>
    </div>
</div>
HTML;
        }

        $safeYear = htmlspecialchars($academicYear, ENT_QUOTES, 'UTF-8');
        $safeTerm = htmlspecialchars($termLabel, ENT_QUOTES, 'UTF-8');
        $safeClass = htmlspecialchars($classLabel, ENT_QUOTES, 'UTF-8');
        return <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Report Cards &mdash; {$schoolName} ({$safeClass})</title>
<style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 20px; background: #f4f4f5; }
    .toolbar { max-width: 820px; margin: 0 auto 16px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { padding: 8px 18px; border-radius: 6px; border: none; background: {$accent}; color: #fff; font-weight: 600; cursor: pointer; }
    .sheet { max-width: 820px; margin: 0 auto 24px; background: #fff; border: 1px solid #d4d4d8; border-radius: 8px; padding: 24px; page-break-after: always; }
    .sheet:last-child { page-break-after: auto; }
    .hdr { display: flex; justify-content: space-between; align-items: center; gap: 14px; border-bottom: 2px solid {$accent}; padding-bottom: 14px; margin-bottom: 16px; }
    .hdr-left { display: flex; align-items: center; gap: 12px; }
    .crest { width: 54px; height: 54px; object-fit: contain; }
    .school { font-size: 19px; font-weight: 700; color: {$accent}; margin: 0; }
    .motto { font-style: italic; font-size: 11.5px; color: #52525b; margin: 2px 0; }
    .meta { font-size: 11px; color: #52525b; }
    .badge { font-family: monospace; font-size: 11.5px; padding: 5px 10px; border: 1px solid #d4d4d8; border-radius: 4px; background: #f8f8fa; white-space: nowrap; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; font-size: 11.5px; background: #f8f8fa; padding: 10px 12px; border-radius: 6px; border: 1px solid #e4e4e7; }
    .grid .k { color: #71717a; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.04em; }
    .grid .v { font-weight: 600; color: #111; margin-top: 2px; }
    .mono { font-family: monospace; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 14px; }
    th { text-align: left; padding: 7px 7px; background: #f4f4f5; border-bottom: 1px solid #d4d4d8; font-size: 10px; text-transform: uppercase; color: #52525b; }
    td { padding: 7px 7px; border-bottom: 1px solid #e4e4e7; }
    .num { text-align: center; font-family: monospace; }
    .remarks-box { background: #f8f8fa; border: 1px solid #e4e4e7; border-radius: 6px; padding: 10px 12px; font-size: 12px; display: flex; flex-direction: column; gap: 6px; margin-bottom: 18px; }
    .sig { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; border-top: 1px solid #d4d4d8; padding-top: 14px; font-size: 11px; color: #52525b; }
    .sig-name { font-weight: 600; color: #111; }
    @media print { .toolbar { display: none; } body { background: #fff; padding: 0; } .sheet { border: none; margin: 0; padding: 0; max-width: none; } }
</style>
</head>
<body>
    <div class="toolbar">
        <strong>{$schoolName} &mdash; {$safeClass} ({$safeYear} &middot; {$safeTerm})</strong>
        <button onclick="window.print()">Print / Save PDF</button>
    </div>
    {$sheetsHtml}
</body>
</html>
HTML;
    }

    private function buildBroadsheetDocument(
        string $schoolName, string $motto, string $contactLine, string $logoUrl, string $accent,
        string $classLabel, string $academicYear, string $termLabel,
        array $subjects, array $orderedIds, array $computed, array $byStudentSubject
    ): string {
        $subHeaders = '';
        foreach ($subjects as $s) {
            $code = htmlspecialchars((string)($s['code'] ?: substr($s['name'], 0, 5)), ENT_QUOTES, 'UTF-8');
            $subHeaders .= '<th class="num" title="' . htmlspecialchars((string)$s['name'], ENT_QUOTES, 'UTF-8') . '">' . $code . '</th>';
        }

        $rowsHtml = '';
        foreach ($orderedIds as $sid) {
            $d = $computed[$sid];
            $stu = $d['student'];
            $cells = '';
            foreach ($subjects as $s) {
                $rec = $byStudentSubject[$sid][$s['id']] ?? null;
                $cells .= '<td class="num">' . ($rec ? rtrim(rtrim(number_format((float)$rec['total_score'], 1), '0'), '.') : '-') . '</td>';
            }
            $rowsHtml .= '<tr>'
                . '<td class="num"><strong>' . $this->ordinal((int)$d['rank']) . '</strong></td>'
                . '<td class="mono">' . htmlspecialchars((string)$stu['admission_no'], ENT_QUOTES, 'UTF-8') . '</td>'
                . '<td><strong>' . htmlspecialchars($stu['first_name'] . ' ' . $stu['last_name'], ENT_QUOTES, 'UTF-8') . '</strong></td>'
                . $cells
                . '<td class="num"><strong>' . number_format($d['total_points'], 1) . '</strong></td>'
                . '<td class="num"><strong>' . number_format($d['average'], 1) . '%</strong></td>'
                . '<td class="num">' . htmlspecialchars((string)$d['overall_grade']['grade'], ENT_QUOTES, 'UTF-8') . '</td>'
                . '</tr>';
        }

        $logoTag = $logoUrl !== '' ? '<img src="' . htmlspecialchars($logoUrl, ENT_QUOTES, 'UTF-8') . '" alt="Crest" style="width:44px;height:44px;object-fit:contain;" />' : '';
        $safeClass = htmlspecialchars($classLabel, ENT_QUOTES, 'UTF-8');
        $safeYear = htmlspecialchars($academicYear, ENT_QUOTES, 'UTF-8');
        $safeTerm = htmlspecialchars($termLabel, ENT_QUOTES, 'UTF-8');
        return <<<HTML
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Class Broadsheet - {$safeClass} ({$safeYear})</title>
<style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; margin: 0; padding: 18px; background: #fff; }
    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid {$accent}; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr-left { display: flex; align-items: center; gap: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #d4d4d8; padding: 6px 7px; }
    th { background: #f4f4f5; text-transform: uppercase; font-size: 10px; color: #3f3f46; }
    .num { text-align: center; font-family: monospace; }
    .mono { font-family: monospace; }
    .actions { text-align: right; margin-bottom: 12px; }
    .actions button { padding: 7px 16px; border: none; border-radius: 5px; background: {$accent}; color: #fff; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { padding: 0; } }
</style>
</head>
<body>
    <div class="actions"><button onclick="window.print()">Print Broadsheet (A4 Landscape)</button></div>
    <div class="hdr">
        <div class="hdr-left">
            {$logoTag}
            <div>
                <div style="font-size:17px;font-weight:700;color:{$accent};">{$schoolName} - Master Class Broadsheet</div>
                <div style="font-size:11px;color:#52525b;">{$contactLine}</div>
            </div>
        </div>
        <div style="font-family:monospace;font-size:12px;">{$safeClass} | {$safeYear} | {$safeTerm}</div>
    </div>
    <table>
        <thead>
            <tr>
                <th class="num">Pos</th>
                <th>Adm No.</th>
                <th>Student Name</th>
                {$subHeaders}
                <th class="num">Total</th>
                <th class="num">Avg</th>
                <th class="num">Grade</th>
            </tr>
        </thead>
        <tbody>{$rowsHtml}</tbody>
    </table>
</body>
</html>
HTML;
    }

    private function computeGrade(float $score, array $scale): array {
        foreach ($scale as $band) {
            $min = (float)($band['min'] ?? 0);
            $max = (float)($band['max'] ?? 100);
            if ($score >= $min && $score <= $max + 0.09) {
                return [
                    'grade'  => (string)($band['grade'] ?? '-'),
                    'remark' => isset($band['remark'])
                        ? (string)$band['remark']
                        : (isset($band['gpa']) ? 'GPA ' . number_format((float)$band['gpa'], 1) : '-'),
                ];
            }
        }
        return ['grade' => '-', 'remark' => '-'];
    }

    private function ordinal(int $n): string {
        $s = ['th', 'st', 'nd', 'rd'];
        $v = $n % 100;
        return $n . ($s[($v - 20) % 10] ?? $s[$v] ?? $s[0]);
    }

    private function fmt(float $n): string {
        return number_format($n, 1);
    }

    private function countOf(array $a): int {
        return count($a);
    }
}
