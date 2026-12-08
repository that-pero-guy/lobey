<?php
declare(strict_types=1);

namespace Lobey\Modules\Support;

use Lobey\Core\PermissionGuard;
use Lobey\Core\RateLimiter;
use Lobey\Database\Phase8Migrator;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Lobey OS - School Support Workspace <-> Office Superadmin Relay Service.
 * Relays school tickets, threaded messages, and device diagnostic snapshots
 * directly to platform_superadmins while keeping internal ops notes isolated.
 */
class SupportRelayService {
    public const CATEGORIES = ['technical', 'billing', 'sync', 'academics', 'bursary', 'onboarding', 'security', 'other'];
    public const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
    public const STATUSES   = ['open', 'in_progress', 'waiting_school', 'resolved', 'closed'];

    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        Phase8Migrator::ensure($pdo);
    }

    // ========================================================================
    // SCHOOL TENANT WORKSPACE METHODS (Strictly tenant-isolated)
    // ========================================================================
    public function listTenantTickets(string $tenantId, array $filters = []): array {
        $sql = "
            SELECT t.*,
                   (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0) AS message_count,
                   (SELECT m.body FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0 ORDER BY m.created_at_ms DESC LIMIT 1) AS last_message_preview,
                   (SELECT m.sender_type FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0 ORDER BY m.created_at_ms DESC LIMIT 1) AS last_sender_type
            FROM support_tickets t
            WHERE t.tenant_id = :tid
        ";
        $params = [':tid' => $tenantId];

        $status = trim((string)($filters['status'] ?? ''));
        if ($status !== '' && $status !== 'all' && in_array($status, self::STATUSES, true)) {
            $sql .= " AND t.status = :status";
            $params[':status'] = $status;
        }

        $q = trim((string)($filters['q'] ?? ''));
        if ($q !== '') {
            $sql .= " AND (t.ticket_no LIKE :q1 OR t.subject LIKE :q2 OR t.created_by_name LIKE :q3)";
            $like = '%' . $q . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
        }

        $sql .= " ORDER BY t.unread_for_school DESC, t.last_message_at DESC LIMIT 200";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = array_map([$this, 'normalizeTicketRow'], $stmt->fetchAll(PDO::FETCH_ASSOC));

        $summaryStmt = $this->pdo->prepare("
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status IN ('open','in_progress') THEN 1 ELSE 0 END) AS active_count,
                SUM(CASE WHEN status = 'waiting_school' THEN 1 ELSE 0 END) AS awaiting_school,
                SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) AS resolved_count,
                SUM(CASE WHEN unread_for_school = 1 THEN 1 ELSE 0 END) AS unread_count
            FROM support_tickets
            WHERE tenant_id = :tid
        ");
        $summaryStmt->execute([':tid' => $tenantId]);
        $sum = $summaryStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        return [
            'tickets' => $rows,
            'summary' => [
                'total'           => (int)($sum['total'] ?? 0),
                'active_count'    => (int)($sum['active_count'] ?? 0),
                'awaiting_school' => (int)($sum['awaiting_school'] ?? 0),
                'resolved_count'  => (int)($sum['resolved_count'] ?? 0),
                'unread_count'    => (int)($sum['unread_count'] ?? 0),
            ],
        ];
    }

    public function getTenantTicketThread(string $tenantId, string $ticketId): array {
        $stmt = $this->pdo->prepare("SELECT * FROM support_tickets WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $stmt->execute([':id' => $ticketId, ':tid' => $tenantId]);
        $ticket = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ticket) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        // Clear school unread flag upon opening thread
        if ((int)$ticket['unread_for_school'] === 1) {
            $this->pdo->prepare("UPDATE support_tickets SET unread_for_school = 0 WHERE id = :id AND tenant_id = :tid")
                ->execute([':id' => $ticketId, ':tid' => $tenantId]);
            $ticket['unread_for_school'] = 0;
        }

        // Strictly exclude internal superadmin ops notes
        $msgStmt = $this->pdo->prepare("
            SELECT id, ticket_id, sender_type, sender_id, sender_name, sender_role, body, created_at_ms, created_at
            FROM support_messages
            WHERE ticket_id = :id AND tenant_id = :tid AND is_internal_note = 0
            ORDER BY created_at_ms ASC
        ");
        $msgStmt->execute([':id' => $ticketId, ':tid' => $tenantId]);

        return [
            'ticket'   => $this->normalizeTicketRow($ticket),
            'messages' => array_map([$this, 'normalizeMessageRow'], $msgStmt->fetchAll(PDO::FETCH_ASSOC)),
        ];
    }

    public function createTenantTicket(array $tenant, array $operator, array $input): array {
        $subject = trim((string)($input['subject'] ?? ''));
        $body = trim((string)($input['message'] ?? $input['body'] ?? ''));
        if (strlen($subject) < 4) {
            throw new RuntimeException('Please provide a clear subject (at least 4 characters).', 422);
        }
        if (strlen($body) < 8) {
            throw new RuntimeException('Please describe your issue or request (at least 8 characters).', 422);
        }

        $category = strtolower(trim((string)($input['category'] ?? 'technical')));
        if (!in_array($category, self::CATEGORIES, true)) {
            $category = 'technical';
        }
        $priority = strtolower(trim((string)($input['priority'] ?? 'normal')));
        if (!in_array($priority, self::PRIORITIES, true)) {
            $priority = 'normal';
        }

        $diagnostics = is_array($input['diagnostics'] ?? null) ? $input['diagnostics'] : null;
        $nowMs = (int)round(microtime(true) * 1000);
        $ticketId = PermissionGuard::uuidv4();
        $msgId = PermissionGuard::uuidv4();
        $ticketNo = 'SUP-' . date('Y') . '-' . strtoupper(substr(str_replace('-', '', $ticketId), 0, 4));

        $senderId = trim((string)($operator['id'] ?? $input['operator_id'] ?? 'terminal'));
        $senderName = trim((string)($operator['full_name'] ?? $input['operator_name'] ?? 'School Staff'));
        $senderEmail = trim((string)($operator['email'] ?? $input['operator_email'] ?? '')) ?: null;
        $senderRole = trim((string)($operator['role'] ?? $input['operator_role'] ?? 'staff'));

        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("
                INSERT INTO support_tickets (
                    id, ticket_no, tenant_id, created_by_user_id, created_by_name, created_by_email, created_by_role,
                    category, priority, status, subject, diagnostics_json,
                    unread_for_admin, unread_for_school, last_message_at, updated_at
                ) VALUES (
                    :id, :tno, :tid, :uid, :uname, :uemail, :urole,
                    :cat, :prio, 'open', :subj, :diag,
                    1, 0, :now1, :now2
                )
            ")->execute([
                ':id'     => $ticketId,
                ':tno'    => $ticketNo,
                ':tid'    => (string)$tenant['id'],
                ':uid'    => $senderId,
                ':uname'  => substr($senderName, 0, 120),
                ':uemail' => $senderEmail ? substr($senderEmail, 0, 160) : null,
                ':urole'  => substr($senderRole, 0, 40),
                ':cat'    => $category,
                ':prio'   => $priority,
                ':subj'   => substr($subject, 0, 180),
                ':diag'   => $diagnostics ? json_encode($diagnostics, JSON_UNESCAPED_SLASHES) : null,
                ':now1'   => $nowMs,
                ':now2'   => $nowMs,
            ]);

            $this->pdo->prepare("
                INSERT INTO support_messages (
                    id, ticket_id, tenant_id, sender_type, sender_id, sender_name, sender_role,
                    body, is_internal_note, created_at_ms
                ) VALUES (
                    :id, :tkid, :tid, 'school', :sid, :sname, :srole,
                    :body, 0, :now
                )
            ")->execute([
                ':id'    => $msgId,
                ':tkid'  => $ticketId,
                ':tid'   => (string)$tenant['id'],
                ':sid'   => $senderId,
                ':sname' => substr($senderName, 0, 120),
                ':srole' => substr($senderRole, 0, 60),
                ':body'  => $body,
                ':now'   => $nowMs,
            ]);

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw new RuntimeException('Could not submit support ticket: ' . $e->getMessage(), 500);
        }

        return $this->getTenantTicketThread((string)$tenant['id'], $ticketId);
    }

    public function replyAsTenant(string $tenantId, array $operator, string $ticketId, string $body): array {
        $cleanBody = trim($body);
        if (strlen($cleanBody) < 2) {
            throw new RuntimeException('Please enter a message before sending.', 422);
        }

        $stmt = $this->pdo->prepare("SELECT * FROM support_tickets WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $stmt->execute([':id' => $ticketId, ':tid' => $tenantId]);
        $ticket = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ticket) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $nextStatus = in_array($ticket['status'], ['waiting_school', 'resolved', 'closed'], true) ? 'open' : (string)$ticket['status'];

        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("
                INSERT INTO support_messages (
                    id, ticket_id, tenant_id, sender_type, sender_id, sender_name, sender_role,
                    body, is_internal_note, created_at_ms
                ) VALUES (
                    :id, :tkid, :tid, 'school', :sid, :sname, :srole,
                    :body, 0, :now
                )
            ")->execute([
                ':id'    => PermissionGuard::uuidv4(),
                ':tkid'  => $ticketId,
                ':tid'   => $tenantId,
                ':sid'   => (string)($operator['id'] ?? 'terminal'),
                ':sname' => substr((string)($operator['full_name'] ?? 'School Staff'), 0, 120),
                ':srole' => substr((string)($operator['role'] ?? 'staff'), 0, 60),
                ':body'  => $cleanBody,
                ':now'   => $nowMs,
            ]);

            $this->pdo->prepare("
                UPDATE support_tickets
                SET status = :st, unread_for_admin = 1, unread_for_school = 0, last_message_at = :now1, updated_at = :now2
                WHERE id = :id AND tenant_id = :tid
            ")->execute([
                ':st'   => $nextStatus,
                ':now1' => $nowMs,
                ':now2' => $nowMs,
                ':id'   => $ticketId,
                ':tid'  => $tenantId,
            ]);

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw new RuntimeException('Could not send reply: ' . $e->getMessage(), 500);
        }

        return $this->getTenantTicketThread($tenantId, $ticketId);
    }

    public function updateTenantTicketStatus(string $tenantId, array $operator, string $ticketId, string $status): array {
        if (!in_array($status, ['open', 'resolved'], true)) {
            throw new RuntimeException('Schools can only resolve or reopen tickets.', 422);
        }
        $stmt = $this->pdo->prepare("SELECT id FROM support_tickets WHERE id = :id AND tenant_id = :tid LIMIT 1");
        $stmt->execute([':id' => $ticketId, ':tid' => $tenantId]);
        if (!$stmt->fetchColumn()) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $this->pdo->prepare("
            UPDATE support_tickets
            SET status = :st, unread_for_admin = :ua, updated_at = :now
            WHERE id = :id AND tenant_id = :tid
        ")->execute([
            ':st'  => $status,
            ':ua'  => $status === 'open' ? 1 : 0,
            ':now' => $nowMs,
            ':id'  => $ticketId,
            ':tid' => $tenantId,
        ]);

        $note = $status === 'resolved'
            ? sprintf('%s marked this request as resolved.', (string)($operator['full_name'] ?? 'School Staff'))
            : sprintf('%s reopened this request for Superadmin review.', (string)($operator['full_name'] ?? 'School Staff'));

        $this->pdo->prepare("
            INSERT INTO support_messages (
                id, ticket_id, tenant_id, sender_type, sender_id, sender_name, sender_role,
                body, is_internal_note, created_at_ms
            ) VALUES (:id, :tkid, :tid, 'system', :sid, 'Lobey Relay', 'system', :body, 0, :now)
        ")->execute([
            ':id'   => PermissionGuard::uuidv4(),
            ':tkid' => $ticketId,
            ':tid'  => $tenantId,
            ':sid'  => (string)($operator['id'] ?? 'terminal'),
            ':body' => $note,
            ':now'  => $nowMs,
        ]);

        return $this->getTenantTicketThread($tenantId, $ticketId);
    }

    // ========================================================================
    // OFFICE SUPERADMIN RELAY METHODS (Multi-Tenant Command Center)
    // ========================================================================
    public function countUnreadForOffice(): int {
        try {
            return (int)$this->pdo->query("
                SELECT COUNT(*) FROM support_tickets
                WHERE unread_for_admin = 1 AND status NOT IN ('resolved','closed')
            ")->fetchColumn();
        } catch (Throwable) {
            return 0;
        }
    }

    public function listAllTicketsForOffice(array $filters = []): array {
        $sql = "
            SELECT t.*,
                   tn.school_name, tn.subdomain, tn.plan_slug, tn.verification_status,
                   (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0) AS message_count,
                   (SELECT m.body FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0 ORDER BY m.created_at_ms DESC LIMIT 1) AS last_message_preview,
                   (SELECT m.sender_type FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = 0 ORDER BY m.created_at_ms DESC LIMIT 1) AS last_sender_type
            FROM support_tickets t
            JOIN tenants tn ON tn.id = t.tenant_id
            WHERE 1=1
        ";
        $params = [];

        $status = trim((string)($filters['status'] ?? ''));
        if ($status !== '' && $status !== 'all') {
            if ($status === 'active') {
                $sql .= " AND t.status IN ('open','in_progress','waiting_school')";
            } elseif (in_array($status, self::STATUSES, true)) {
                $sql .= " AND t.status = :status";
                $params[':status'] = $status;
            }
        }

        $priority = trim((string)($filters['priority'] ?? ''));
        if ($priority !== '' && $priority !== 'all' && in_array($priority, self::PRIORITIES, true)) {
            $sql .= " AND t.priority = :prio";
            $params[':prio'] = $priority;
        }

        $category = trim((string)($filters['category'] ?? ''));
        if ($category !== '' && $category !== 'all' && in_array($category, self::CATEGORIES, true)) {
            $sql .= " AND t.category = :cat";
            $params[':cat'] = $category;
        }

        $q = trim((string)($filters['q'] ?? ''));
        if ($q !== '') {
            $sql .= " AND (t.ticket_no LIKE :q1 OR t.subject LIKE :q2 OR tn.school_name LIKE :q3 OR tn.subdomain LIKE :q4 OR t.created_by_name LIKE :q5)";
            $like = '%' . $q . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
            $params[':q4'] = $like;
            $params[':q5'] = $like;
        }

        $sql .= "
            ORDER BY
                t.unread_for_admin DESC,
                FIELD(t.status, 'open', 'in_progress', 'waiting_school', 'resolved', 'closed') ASC,
                FIELD(t.priority, 'urgent', 'high', 'normal', 'low') ASC,
                t.last_message_at DESC
            LIMIT 250
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $tickets = array_map([$this, 'normalizeTicketRow'], $stmt->fetchAll(PDO::FETCH_ASSOC));

        $k = $this->pdo->query("
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status IN ('open','in_progress') THEN 1 ELSE 0 END) AS open_queue,
                SUM(CASE WHEN status = 'waiting_school' THEN 1 ELSE 0 END) AS waiting_school,
                SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) AS resolved_count,
                SUM(CASE WHEN priority IN ('urgent','high') AND status NOT IN ('resolved','closed') THEN 1 ELSE 0 END) AS urgent_high,
                SUM(CASE WHEN unread_for_admin = 1 AND status NOT IN ('resolved','closed') THEN 1 ELSE 0 END) AS unread_count
            FROM support_tickets
        ")->fetch(PDO::FETCH_ASSOC) ?: [];

        return [
            'tickets' => $tickets,
            'kpis'    => [
                'total'          => (int)($k['total'] ?? 0),
                'open_queue'     => (int)($k['open_queue'] ?? 0),
                'waiting_school' => (int)($k['waiting_school'] ?? 0),
                'resolved_count' => (int)($k['resolved_count'] ?? 0),
                'urgent_high'    => (int)($k['urgent_high'] ?? 0),
                'unread_count'   => (int)($k['unread_count'] ?? 0),
            ],
        ];
    }

    public function getOfficeTicketThread(string $ticketId): array {
        $stmt = $this->pdo->prepare("
            SELECT t.*,
                   tn.school_name, tn.subdomain, tn.plan_slug, tn.verification_status
            FROM support_tickets t
            JOIN tenants tn ON tn.id = t.tenant_id
            WHERE t.id = :id
            LIMIT 1
        ");
        $stmt->execute([':id' => $ticketId]);
        $ticket = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ticket) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        if ((int)$ticket['unread_for_admin'] === 1) {
            $this->pdo->prepare("UPDATE support_tickets SET unread_for_admin = 0 WHERE id = :id")
                ->execute([':id' => $ticketId]);
            $ticket['unread_for_admin'] = 0;
        }

        $msgStmt = $this->pdo->prepare("
            SELECT id, ticket_id, sender_type, sender_id, sender_name, sender_role, body, is_internal_note, created_at_ms, created_at
            FROM support_messages
            WHERE ticket_id = :id
            ORDER BY created_at_ms ASC
        ");
        $msgStmt->execute([':id' => $ticketId]);

        return [
            'ticket'   => $this->normalizeTicketRow($ticket),
            'messages' => array_map([$this, 'normalizeMessageRow'], $msgStmt->fetchAll(PDO::FETCH_ASSOC)),
        ];
    }

    public function replyAsSuperadmin(array $officeAdmin, string $ticketId, string $body, bool $isInternalNote = false, ?string $newStatus = null): array {
        $cleanBody = trim($body);
        if (strlen($cleanBody) < 2) {
            throw new RuntimeException('Reply message cannot be empty.', 422);
        }

        $stmt = $this->pdo->prepare("SELECT * FROM support_tickets WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $ticketId]);
        $ticket = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ticket) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $nextStatus = (string)$ticket['status'];
        if ($newStatus !== null && in_array($newStatus, self::STATUSES, true)) {
            $nextStatus = $newStatus;
        } elseif (!$isInternalNote && $nextStatus === 'open') {
            $nextStatus = 'waiting_school';
        }

        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("
                INSERT INTO support_messages (
                    id, ticket_id, tenant_id, sender_type, sender_id, sender_name, sender_role,
                    body, is_internal_note, created_at_ms
                ) VALUES (
                    :id, :tkid, :tid, 'superadmin', :sid, :sname, :srole,
                    :body, :internal, :now
                )
            ")->execute([
                ':id'       => PermissionGuard::uuidv4(),
                ':tkid'     => $ticketId,
                ':tid'      => (string)$ticket['tenant_id'],
                ':sid'      => (string)($officeAdmin['id'] ?? ''),
                ':sname'    => substr((string)($officeAdmin['full_name'] ?? 'Lobey Superadmin'), 0, 120),
                ':srole'    => substr((string)($officeAdmin['role'] ?? 'platform_superadmin'), 0, 60),
                ':body'     => $cleanBody,
                ':internal' => $isInternalNote ? 1 : 0,
                ':now'      => $nowMs,
            ]);

            $this->pdo->prepare("
                UPDATE support_tickets
                SET status = :st,
                    assigned_admin_id = COALESCE(assigned_admin_id, :aid),
                    assigned_admin_name = COALESCE(assigned_admin_name, :aname),
                    unread_for_admin = 0,
                    unread_for_school = CASE WHEN :is_pub = 1 THEN 1 ELSE unread_for_school END,
                    last_message_at = CASE WHEN :is_pub2 = 1 THEN :now1 ELSE last_message_at END,
                    updated_at = :now2
                WHERE id = :id
            ")->execute([
                ':st'      => $nextStatus,
                ':aid'     => (string)($officeAdmin['id'] ?? ''),
                ':aname'   => substr((string)($officeAdmin['full_name'] ?? 'Lobey Superadmin'), 0, 120),
                ':is_pub'  => $isInternalNote ? 0 : 1,
                ':is_pub2' => $isInternalNote ? 0 : 1,
                ':now1'    => $nowMs,
                ':now2'    => $nowMs,
                ':id'      => $ticketId,
            ]);

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw new RuntimeException('Could not send Superadmin reply: ' . $e->getMessage(), 500);
        }

        $this->writeAudit(
            $officeAdmin,
            $isInternalNote ? 'support_internal_note' : 'support_reply_relayed',
            $ticketId,
            sprintf(
                '%s on %s (%s)',
                $isInternalNote ? 'Added internal note' : 'Relayed reply to school',
                $ticket['ticket_no'],
                $nextStatus
            )
        );

        return $this->getOfficeTicketThread($ticketId);
    }

    public function updateOfficeTicket(array $officeAdmin, string $ticketId, array $changes): array {
        $stmt = $this->pdo->prepare("SELECT * FROM support_tickets WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $ticketId]);
        $ticket = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ticket) {
            throw new RuntimeException('Support ticket not found.', 404);
        }

        $sets = [];
        $params = [':id' => $ticketId];
        $summaryParts = [];

        if (isset($changes['status']) && in_array((string)$changes['status'], self::STATUSES, true)) {
            $sets[] = 'status = :st';
            $params[':st'] = (string)$changes['status'];
            $summaryParts[] = 'status -> ' . $changes['status'];
        }
        if (isset($changes['priority']) && in_array((string)$changes['priority'], self::PRIORITIES, true)) {
            $sets[] = 'priority = :prio';
            $params[':prio'] = (string)$changes['priority'];
            $summaryParts[] = 'priority -> ' . $changes['priority'];
        }
        if (!empty($changes['assign_to_me'])) {
            $sets[] = 'assigned_admin_id = :aid';
            $sets[] = 'assigned_admin_name = :aname';
            $params[':aid'] = (string)($officeAdmin['id'] ?? '');
            $params[':aname'] = substr((string)($officeAdmin['full_name'] ?? 'Lobey Superadmin'), 0, 120);
            $summaryParts[] = 'assigned to ' . $params[':aname'];
        }

        if (empty($sets)) {
            return $this->getOfficeTicketThread($ticketId);
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $sets[] = 'updated_at = :now';
        $params[':now'] = $nowMs;

        $this->pdo->prepare('UPDATE support_tickets SET ' . implode(', ', $sets) . ' WHERE id = :id')
            ->execute($params);

        $this->writeAudit(
            $officeAdmin,
            'support_ticket_updated',
            $ticketId,
            sprintf('Updated %s (%s)', $ticket['ticket_no'], implode(', ', $summaryParts))
        );

        return $this->getOfficeTicketThread($ticketId);
    }

    private function writeAudit(array $admin, string $action, string $ticketId, string $summary): void {
        try {
            $this->pdo->prepare("
                INSERT INTO platform_audit_logs (id, admin_id, admin_email, action, target_type, target_id, summary, ip_address)
                VALUES (:id, :aid, :email, :act, 'support_ticket', :tid, :sum, :ip)
            ")->execute([
                ':id'    => PermissionGuard::uuidv4(),
                ':aid'   => $admin['id'] ?? null,
                ':email' => (string)($admin['email'] ?? 'office@lobey.app'),
                ':act'   => $action,
                ':tid'   => $ticketId,
                ':sum'   => substr($summary, 0, 250),
                ':ip'    => RateLimiter::clientIp(),
            ]);
        } catch (Throwable) {
            // Non-fatal
        }
    }

    private function normalizeTicketRow(array $row): array {
        $diag = null;
        if (!empty($row['diagnostics_json'])) {
            $diag = json_decode((string)$row['diagnostics_json'], true) ?: null;
        }
        $row['diagnostics'] = $diag;
        unset($row['diagnostics_json']);
        $row['unread_for_admin'] = (int)($row['unread_for_admin'] ?? 0) === 1;
        $row['unread_for_school'] = (int)($row['unread_for_school'] ?? 0) === 1;
        $row['message_count'] = (int)($row['message_count'] ?? 0);
        $row['last_message_at'] = (int)($row['last_message_at'] ?? 0);
        $row['updated_at'] = (int)($row['updated_at'] ?? 0);
        return $row;
    }

    private function normalizeMessageRow(array $row): array {
        $row['is_internal_note'] = (int)($row['is_internal_note'] ?? 0) === 1;
        $row['created_at_ms'] = (int)($row['created_at_ms'] ?? 0);
        return $row;
    }
}
