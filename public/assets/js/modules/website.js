import { escapeHtml, setButtonLoading, triggerMicroBurst } from '../ui/components.js';
import {
    renderLongPressButton,
    bindLongPressButton,
    renderWindowBadge,
    renderMorphingText,
    renderMorphingTextInString,
    openAsanshayShowcaseModal,
    initShadcnAsanshay
} from '../ui/shadcn-asanshay.js';
import {
    mountRichTextEditor,
    renderRichHtml,
    isRichTextEmpty
} from '../ui/rich-editor.js';
import {
    bindSortableList,
    arrayMove,
    bindFileDropzone
} from '../ui/drag-drop.js';
import { toast } from '../ui/notifications.js';
import { openMenu } from '../ui/overlays.js';

const DEFAULT_WEBSITE_SECTION_ORDER = ['stats', 'about', 'features', 'programs', 'testimonials', 'announcements', 'contact'];
const WEBSITE_SECTION_META = {
    stats: { key: 'show_stats', label: 'Key Highlights / Stats' },
    about: { key: 'show_about', label: "About & Principal's Welcome" },
    features: { key: 'show_features', label: 'Campus Pillars & Features' },
    programs: { key: 'show_programs', label: 'Academic Programs & Stages' },
    testimonials: { key: 'show_testimonials', label: 'Testimonials & Quotes' },
    announcements: { key: 'show_announcements', label: 'Campus News & Notices' },
    contact: { key: 'show_contact', label: 'Campus Contact Card' }
};

// ============================================================================
// WEBSITE PRESET CATALOG (5 Distinct School Design Systems + Sample Copy)
// ============================================================================
export const WEBSITE_PRESETS = [
    {
        id: 'heritage_ivory',
        name: 'Heritage Ivory',
        category: 'Classic Academy',
        mode: 'light',
        description: 'Warm archival paper, Oxford navy typography, and antique gold accents for distinguished academies.',
        defaultAccent: '#9A7432',
        swatches: ['#FAF8F4', '#162032', '#9A7432'],
        previewStyle: {
            bg: '#FAF8F4',
            heroBg: '#F2EDE3',
            heroInk: '#162032',
            accent: '#9A7432',
            cardBg: '#FFFFFF',
            heroAlign: 'center'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Est. Academic Tradition · Excellence & Character',
            hero_title: `Welcome to ${schoolName}`,
            hero_subtitle: 'A distinguished learning community cultivating scholarship, integrity, and principled leadership across every stage of education.',
            primary_cta_label: 'School Portal Sign In',
            secondary_cta_label: 'Explore Academics',
            about_heading: 'Rooted in tradition, prepared for tomorrow.',
            about_text: `${schoolName} pairs rigorous curriculum standards with close faculty mentorship, small seminar-style classes, and a rich co-curricular tradition that shapes confident, articulate graduates.`,
            principal_quote: 'Education is not merely the mastery of examinations, but the steady formation of curious minds and generous citizens.',
            principal_name: 'Office of the Principal',
            principal_title: 'Head of School',
            admissions_title: 'Admissions Open for 2026/2027',
            admissions_note: 'Prospective families are invited to schedule a campus tour and entrance assessment through our Admissions Office.',
            admissions_cta: 'Admissions & Visits',
            contact_heading: `Visit ${schoolName}`,
            stats: [
                { value: '99%', label: 'Examination Distinction Rate' },
                { value: '14:1', label: 'Student-to-Faculty Ratio' },
                { value: '18+', label: 'Clubs & Societies' },
                { value: '100%', label: 'University & College Placement' }
            ],
            programs: [
                { icon: 'fa-solid fa-book-open', title: 'Classical Humanities & Languages', description: 'Deep literacy, rhetoric, history, and modern languages built for clear thought and communication.' },
                { icon: 'fa-solid fa-flask', title: 'Sciences & Inquiry Labs', description: 'Hands-on laboratory discovery in physics, chemistry, biology, and applied mathematics.' },
                { icon: 'fa-solid fa-award', title: 'Character & Leadership', description: 'Prefectship, debate societies, community service, and athletics woven into weekly campus life.' }
            ],
            announcements: [
                { tag: 'Admissions', title: 'Entrance Assessment Registration Now Open', summary: 'Applications for incoming cohorts are open at the administrative registry Monday through Friday.' },
                { tag: 'Campus Life', title: 'Annual Inter-House Sports & Speech Day', summary: 'Parents and alumni are warmly invited to join us on the main quadrangle for our termly celebration.' }
            ]
        })
    },
    {
        id: 'modern_campus',
        name: 'Modern Campus',
        category: 'Contemporary K–12',
        mode: 'light',
        description: 'Crisp daylight surfaces, royal cobalt highlights, and a split hero built for forward-thinking schools.',
        defaultAccent: '#1D4ED8',
        swatches: ['#FFFFFF', '#F3F6FB', '#1D4ED8'],
        previewStyle: {
            bg: '#FFFFFF',
            heroBg: '#F4F7FC',
            heroInk: '#0F172A',
            accent: '#1D4ED8',
            cardBg: '#FFFFFF',
            heroAlign: 'split'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Accredited K–12 Learning Community',
            hero_title: `Future-ready learning at ${schoolName}`,
            hero_subtitle: 'Empowering students with modern STEM laboratories, creative studios, and personalized academic guidance in a welcoming campus.',
            primary_cta_label: 'Open Portal',
            secondary_cta_label: 'Our Programs',
            about_heading: 'Active, student-centered learning.',
            about_text: `At ${schoolName}, every classroom is designed around curiosity, collaboration, and measurable academic mastery—supported by real-time parent communication and dedicated educators.`,
            principal_quote: 'When students feel known, challenged, and supported every day, remarkable academic growth follows naturally.',
            principal_name: 'School Leadership Team',
            principal_title: 'Principal & Academic Dean',
            admissions_title: 'Now Enrolling — New Academic Session',
            admissions_note: 'Discover our classrooms, meet our teachers, and begin your child’s admission assessment with our Registrar.',
            admissions_cta: 'Contact Admissions',
            contact_heading: `Connect with ${schoolName}`,
            stats: [
                { value: '100%', label: 'Certified Educators' },
                { value: '16:1', label: 'Average Class Ratio' },
                { value: '24+', label: 'STEM & Creative Clubs' },
                { value: '5 Days', label: 'Enrichment & Mentorship' }
            ],
            programs: [
                { icon: 'fa-solid fa-microchip', title: 'STEM, Coding & Robotics', description: 'Project-based engineering, computer science, and numeracy labs from primary through senior school.' },
                { icon: 'fa-solid fa-palette', title: 'Creative Arts & Design', description: 'Visual studio arts, music ensembles, drama, and digital media storytelling.' },
                { icon: 'fa-solid fa-futbol', title: 'Athletics & Student Wellness', description: 'Team sports, physical education, and pastoral counseling that support the whole child.' }
            ],
            announcements: [
                { tag: 'Enrollment', title: 'Open House & Campus Discovery Day', summary: 'Tour our classrooms, science labs, and library with our admissions team every Wednesday morning.' },
                { tag: 'Academics', title: 'Termly Report Cards & Parent Conferences', summary: 'Families can review continuous assessment progress and schedule faculty check-ins via the school portal.' }
            ]
        })
    },
    {
        id: 'obsidian_editorial',
        name: 'Obsidian Editorial',
        category: 'Lobey Signature Dark',
        mode: 'dark',
        description: 'Calm dark monochrome surfaces with warm editorial serif headings and understated precision.',
        defaultAccent: '#F3F2EE',
        swatches: ['#0B0C0E', '#14171D', '#F3F2EE'],
        previewStyle: {
            bg: '#0B0C0E',
            heroBg: '#0B0C0E',
            heroInk: '#F3F2EE',
            accent: '#F3F2EE',
            cardBg: '#121418',
            heroAlign: 'left'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Accredited Educational Institution',
            hero_title: `Welcome to ${schoolName}`,
            hero_subtitle: 'Nurturing academic excellence, character, and lifelong curiosity through thoughtful teaching and structured mentorship.',
            primary_cta_label: 'Staff & Student Portal Sign In',
            secondary_cta_label: 'Learn More',
            about_heading: 'Built for thoughtful learning.',
            about_text: `${schoolName} combines structured curriculum standards with individualized mentorship to prepare students for higher education, scholarship, and ethical leadership.`,
            principal_quote: 'Calm focus, disciplined scholarship, and mutual respect define every room on our campus.',
            principal_name: 'Office of the Principal',
            principal_title: 'Head of Institution',
            admissions_title: 'Admissions Open',
            admissions_note: 'Admissions for the upcoming academic session are currently open. Visit the administrative office for entrance assessment schedules.',
            admissions_cta: 'Campus Info',
            contact_heading: `Visit ${schoolName}`,
            stats: [
                { value: '98%', label: 'Annual Pass Rate' },
                { value: '15:1', label: 'Mentorship Ratio' },
                { value: '12+', label: 'Academic Societies' },
                { value: '3 Terms', label: 'Structured Assessment' }
            ],
            programs: [
                { icon: 'fa-solid fa-graduation-cap', title: 'Structured Core Curriculum', description: 'Aligned with national and international benchmarks with transparent termly assessments.' },
                { icon: 'fa-solid fa-compass', title: 'Guided Mentorship', description: 'Dedicated form tutors tracking academic progress, attendance, and personal growth.' },
                { icon: 'fa-solid fa-landmark', title: 'College & Career Readiness', description: 'Targeted preparation for external examinations, scholarships, and university admissions.' }
            ],
            announcements: [
                { tag: 'Notice', title: 'New Term Academic Calendar Published', summary: 'Resumption dates, continuous assessment windows, and examination timetables are now live.' },
                { tag: 'Admissions', title: 'Transfer & Entry Assessments', summary: 'Placement assessments are conducted weekly by appointment at the school registry.' }
            ]
        })
    },
    {
        id: 'emerald_scholar',
        name: 'Emerald Scholar',
        category: 'Warm Collegiate',
        mode: 'light',
        description: 'Deep botanical green hero band paired with sage-cream surfaces and warm amber collegiate accents.',
        defaultAccent: '#134E3A',
        swatches: ['#103B2C', '#F4F8F5', '#C6882B'],
        previewStyle: {
            bg: '#F4F8F5',
            heroBg: '#103B2C',
            heroInk: '#F4F8F5',
            accent: '#C6882B',
            cardBg: '#FFFFFF',
            heroAlign: 'band'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Nurturing Minds · Growing Leaders',
            hero_title: `Where every learner thrives at ${schoolName}`,
            hero_subtitle: 'A vibrant, supportive school environment blending strong foundational literacy, outdoor discovery, and purposeful academics.',
            primary_cta_label: 'Sign In to Portal',
            secondary_cta_label: 'Discover Campus',
            about_heading: 'A campus built around belonging and curiosity.',
            about_text: `At ${schoolName}, we nurture confident learners through strong teacher-family partnerships, serene learning spaces, and balanced emphasis on academics, arts, and character.`,
            principal_quote: 'Every child carries unique potential; our calling is to provide the soil, discipline, and encouragement for it to flourish.',
            principal_name: 'Head of School',
            principal_title: `${schoolName} Leadership`,
            admissions_title: 'Applications Open — Join Our Community',
            admissions_note: 'Schedule a family visit to meet our educators and learn about enrollment openings across our school divisions.',
            admissions_cta: 'Plan a Visit',
            contact_heading: `Welcome to ${schoolName}`,
            stats: [
                { value: '100%', label: 'Dedicated Form Tutors' },
                { value: '12:1', label: 'Small-Group Focus' },
                { value: '15+', label: 'Co-Curricular Activities' },
                { value: '4 Pillars', label: 'Mind, Heart, Craft & Service' }
            ],
            programs: [
                { icon: 'fa-solid fa-seedling', title: 'Foundational & Early Years', description: 'Joyful literacy, phonics, numeracy, and sensory exploration in nurturing classrooms.' },
                { icon: 'fa-solid fa-microscope', title: 'Environmental & Life Sciences', description: 'Hands-on scientific inquiry, campus gardens, and ecological stewardship projects.' },
                { icon: 'fa-solid fa-music', title: 'Arts, Choir & Community', description: 'Choral music, visual arts, cultural heritage showcases, and community outreach.' }
            ],
            announcements: [
                { tag: 'Community', title: 'Parent-Teacher Partnership Forum', summary: 'Join faculty and school leaders as we review learning goals and upcoming campus initiatives.' },
                { tag: 'Admissions', title: 'Sibling & Early Entry Applications', summary: 'Priority placement slots are open for the upcoming session—contact the office for details.' }
            ]
        })
    },
    {
        id: 'crimson_prep',
        name: 'Crimson Prep',
        category: 'Honors Preparatory',
        mode: 'light',
        description: 'Bold burgundy institutional identity on crisp parchment surfaces with a structured honors layout.',
        defaultAccent: '#7C192A',
        swatches: ['#6E1423', '#FCFBF9', '#1B1D22'],
        previewStyle: {
            bg: '#FCFBF9',
            heroBg: '#6E1423',
            heroInk: '#FCFBF9',
            accent: '#7C192A',
            cardBg: '#FFFFFF',
            heroAlign: 'split-dark'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Honors & Preparatory Institution',
            hero_title: `Academic distinction at ${schoolName}`,
            hero_subtitle: 'Setting a high standard in scholarship, examination readiness, athletics, and disciplined personal leadership.',
            primary_cta_label: 'Portal Access',
            secondary_cta_label: 'Academic Divisions',
            about_heading: 'High expectations paired with unwavering support.',
            about_text: `${schoolName} prepares scholars for competitive national and international examinations through structured mastery tracking, seminar coaching, and vibrant house leadership.`,
            principal_quote: 'Excellence is a daily habit—cultivated through clear expectations, attentive teaching, and pride in honest work.',
            principal_name: 'Office of the Headmaster',
            principal_title: 'Academic Administration',
            admissions_title: 'Entrance Examination Dates Announced',
            admissions_note: 'Registration forms and entrance syllabus guides are available at the Admissions Registry during office hours.',
            admissions_cta: 'Registry Hours',
            contact_heading: `Admissions & Campus Office`,
            stats: [
                { value: '99.4%', label: 'External Exam Success' },
                { value: '4 Houses', label: 'Collegiate House System' },
                { value: '20+', label: 'Honors & Debate Prizes' },
                { value: '100%', label: 'Structured Term Reports' }
            ],
            programs: [
                { icon: 'fa-solid fa-scale-balanced', title: 'Honors & Examination Track', description: 'Intensive continuous assessment, mock clinics, and individualized academic advising.' },
                { icon: 'fa-solid fa-atom', title: 'Applied Sciences & Computing', description: 'Well-equipped laboratories for natural sciences, mathematics, and information technology.' },
                { icon: 'fa-solid fa-trophy', title: 'Debate, Leadership & Sports', description: 'Inter-school debate championships, prefect training, and competitive campus athletics.' }
            ],
            announcements: [
                { tag: 'Examinations', title: 'Scholarship & Entrance Examination Registration', summary: 'Merit scholarships and general admission sittings are open for eligible candidates.' },
                { tag: 'Honors', title: 'Termly Dean’s List & Academic Commendations', summary: 'Celebrating top-performing scholars across every division at our end-of-term assembly.' }
            ]
        })
    },
    {
        id: 'sapphire_polytech',
        name: 'Sapphire Polytech',
        category: 'STEM & Technology',
        mode: 'dark',
        description: 'Futuristic telemetry dark mode with electric cyan and digital sapphire accents designed for STEM & technology academies.',
        defaultAccent: '#06B6D4',
        defaultSecondaryAccent: '#38BDF8',
        defaultHeroLayout: 'split',
        defaultRadius: 'sharp',
        defaultFontPairing: 'mono_tech',
        swatches: ['#070E1A', '#0F1E36', '#06B6D4'],
        previewStyle: {
            bg: '#070E1A',
            heroBg: '#091424',
            heroInk: '#F0F9FF',
            accent: '#06B6D4',
            cardBg: '#0E1A2E',
            heroAlign: 'split'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Center for Applied Engineering, Computing & Science',
            hero_title: `Innovating tomorrow at ${schoolName}`,
            hero_subtitle: 'Fostering tomorrow’s inventors, computational thinkers, and scientific pioneers through research-grade laboratories and project mentorship.',
            primary_cta_label: 'Student & Lab Portal',
            secondary_cta_label: 'STEM Curriculum',
            about_heading: 'Hands-on discovery, computational rigour.',
            about_text: `${schoolName} unites rigorous science and mathematical foundations with real-world prototyping, algorithmic problem-solving, and cross-disciplinary innovation challenges.`,
            principal_quote: 'We do not simply teach theory from textbooks; our students build, test, refine, and solve real community challenges.',
            principal_name: 'Director of Academic Technology',
            principal_title: 'Dean of STEM & Innovation',
            admissions_title: 'STEM Aptitude & Entrance Sittings Open',
            admissions_note: 'Prospective candidates in robotics, computing, and pure sciences are invited to register for upcoming assessment sessions.',
            admissions_cta: 'Register for Assessment',
            contact_heading: `Engineering & Campus Lab Office`,
            stats: [
                { value: '100%', label: 'Hands-on Lab Access' },
                { value: '8:1', label: 'Lab Station Ratio' },
                { value: '14+', label: 'Robotics & Coding Teams' },
                { value: '18', label: 'Patents & Science Fair Honors' }
            ],
            programs: [
                { icon: 'fa-solid fa-microchip', title: 'Robotics, IoT & Applied Hardware', description: 'Embedded systems, microcontrollers, sensor engineering, and automation competitions.' },
                { icon: 'fa-solid fa-code', title: 'Software Engineering & AI Literacy', description: 'Python, web systems, data algorithms, and ethical artificial intelligence fundamentals.' },
                { icon: 'fa-solid fa-flask', title: 'Experimental Physics & Chemistry', description: 'Advanced wet and dry analytical laboratories with precision digital instrumentation.' }
            ],
            announcements: [
                { tag: 'Hackathon', title: 'Annual Inter-School Robotics & AI Olympiad', summary: 'Student engineering teams will showcase autonomous vehicles and automated agricultural solutions.' },
                { tag: 'Admissions', title: 'Technology Scholarship Sittings Announced', summary: 'Full and partial merit awards available for top performers in our technical entrance exams.' }
            ]
        })
    },
    {
        id: 'pastel_montessori',
        name: 'Pastel Montessori',
        category: 'Early Years & Montessori',
        mode: 'light',
        description: 'Joyful warm cream canvas with soft terracotta and sage tones, friendly curves, and nurturing whole-child storytelling.',
        defaultAccent: '#E07A5F',
        defaultSecondaryAccent: '#81B29A',
        defaultHeroLayout: 'center',
        defaultRadius: 'pill',
        defaultFontPairing: 'rounded_friendly',
        swatches: ['#FFFDF9', '#F4EDE4', '#E07A5F'],
        previewStyle: {
            bg: '#FFFDF9',
            heroBg: '#F7EFE2',
            heroInk: '#2D3142',
            accent: '#E07A5F',
            cardBg: '#FFFFFF',
            heroAlign: 'center'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Nurturing Wonder · Sensory & Whole-Child Growth',
            hero_title: `Joyful beginnings at ${schoolName}`,
            hero_subtitle: 'A warm, curiosity-driven sanctuary where young children explore foundational literacy, nature, art, and collaborative friendship at their natural pace.',
            primary_cta_label: 'Parent & Family Portal',
            secondary_cta_label: 'Our Learning Spaces',
            about_heading: 'Where childhood wonder meets thoughtful guidance.',
            about_text: `At ${schoolName}, we believe every child is naturally curious. Our prepared environments encourage hands-on sensory discovery, practical life skills, early reading, and emotional self-regulation.`,
            principal_quote: 'The goal of early education is not to fill a vessel, but to kindle a lifelong love of discovery in a warm, safe home away from home.',
            principal_name: 'Early Years Coordinator',
            principal_title: 'Head of Montessori & Foundations',
            admissions_title: 'Toddler & Primary Cohorts Enrolling',
            admissions_note: 'Parent observation mornings and campus garden walkthroughs are scheduled weekly. Reserve your family spot today.',
            admissions_cta: 'Book Observation Morning',
            contact_heading: `Visit Our Garden Campus`,
            stats: [
                { value: '100%', label: 'Montessori-Certified Guides' },
                { value: '6:1', label: 'Nurturing Attention Ratio' },
                { value: '100%', label: 'Organic Sensory Playgrounds' },
                { value: '3+', label: 'Nature & Garden Discovery Labs' }
            ],
            programs: [
                { icon: 'fa-solid fa-seedling', title: 'Sensory & Practical Life Foundation', description: 'Motor coordination, mindful independence, daily practical crafts, and sensory material exploration.' },
                { icon: 'fa-solid fa-book-open', title: 'Phonics, Storytelling & Early Languages', description: 'Rich phonemic awareness, expressive reading circles, and gentle bilingual immersion.' },
                { icon: 'fa-solid fa-palette', title: 'Studio Arts, Music & Creative Movement', description: 'Clay modeling, natural pigments, rhythmic instruments, and joyful movement expression.' }
            ],
            announcements: [
                { tag: 'Community', title: 'Saturday Family Garden & Play Morning', summary: 'Join our faculty in the orchard for outdoor tactile exploration and tea with school leadership.' },
                { tag: 'Enrollment', title: 'Upcoming Term Intake & Play-Date Assessments', summary: 'Early reservation slots for toddlers and kindergarten divisions are now open.' }
            ]
        })
    },
    {
        id: 'pacific_academy',
        name: 'Pacific Academy',
        category: 'Coastal & International',
        mode: 'light',
        description: 'Crisp seafoam surfaces, deep oceanic navy band, vibrant aqua accents, and global International Baccalaureate focus.',
        defaultAccent: '#0284C7',
        defaultSecondaryAccent: '#0D9488',
        defaultHeroLayout: 'band',
        defaultRadius: 'modern',
        defaultFontPairing: 'sans_geometric',
        swatches: ['#F0FDF4', '#0C4A6E', '#0284C7'],
        previewStyle: {
            bg: '#F0FDF4',
            heroBg: '#082F49',
            heroInk: '#F0FDF4',
            accent: '#0284C7',
            cardBg: '#FFFFFF',
            heroAlign: 'band'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'International Baccalaureate & Global Perspectives',
            hero_title: `Global minds, boundless horizons at ${schoolName}`,
            hero_subtitle: 'Preparing bilingual, globally conscious scholars with internationally recognized academic frameworks, environmental stewardship, and leadership diplomacy.',
            primary_cta_label: 'Campus Community Portal',
            secondary_cta_label: 'Global Diploma Tracks',
            about_heading: 'An international education for a connected world.',
            about_text: `${schoolName} equips students with critical cross-cultural communication, rigorous international accreditation, environmental marine sciences, and world university pathways.`,
            principal_quote: 'We guide our students to see themselves not merely as exam candidates, but as responsible stewards of a shared global future.',
            principal_name: 'Director of International Programs',
            principal_title: 'Head of Global Studies',
            admissions_title: 'Global Entry Assessments Open',
            admissions_note: 'Applications for international day students and transfer scholars are now open with our International Admissions Office.',
            admissions_cta: 'International Admissions',
            contact_heading: `Admissions & International Desk`,
            stats: [
                { value: '100%', label: 'Global Curriculum Accreditation' },
                { value: '3+', label: 'World Languages Offered' },
                { value: '25+', label: 'Global University Placements' },
                { value: '100%', label: 'Community Service Hours' }
            ],
            programs: [
                { icon: 'fa-solid fa-globe', title: 'International Baccalaureate Track', description: 'Theory of Knowledge, rigorous extended essays, and balanced global curricula.' },
                { icon: 'fa-solid fa-water', title: 'Environmental & Marine Science', description: 'Field research, water ecosystems, conservation projects, and climate initiatives.' },
                { icon: 'fa-solid fa-comments', title: 'Modern World Languages & Debate', description: 'Advanced fluency in French, Spanish, Mandarin, and inter-school Model United Nations.' }
            ],
            announcements: [
                { tag: 'Global Forum', title: 'Annual Model United Nations Conference', summary: 'Student delegates from 12 regional schools convene on campus for policy debates.' },
                { tag: 'Academics', title: 'World University Fair & Scholarship Day', summary: 'Admissions representatives from overseas colleges meet senior students and families.' }
            ]
        })
    },
    {
        id: 'regal_amethyst',
        name: 'Regal Amethyst',
        category: 'Conservatory & Lyceum',
        mode: 'light',
        description: 'Stately imperial amethyst and antique amber accents, refined serif typography, and rich fine arts & classical scholarship heritage.',
        defaultAccent: '#7E22CE',
        defaultSecondaryAccent: '#D97706',
        defaultHeroLayout: 'split',
        defaultRadius: 'classic',
        defaultFontPairing: 'editorial_serif',
        swatches: ['#FAF5FF', '#2E1065', '#D97706'],
        previewStyle: {
            bg: '#FAF5FF',
            heroBg: '#2E1065',
            heroInk: '#FAF5FF',
            accent: '#D97706',
            cardBg: '#FFFFFF',
            heroAlign: 'split-dark'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Classical Lyceum · Conservatory of Arts & Letters',
            hero_title: `Refined scholarship at ${schoolName}`,
            hero_subtitle: 'Cultivating eloquence, musical mastery, visual artistry, and philosophical inquiry in an inspiring collegiate atmosphere.',
            primary_cta_label: 'Conservatory Sign In',
            secondary_cta_label: 'Our Arts & Humanities',
            about_heading: 'Eloquence, artistic mastery, and classical thought.',
            about_text: `${schoolName} unites disciplined intellectual study with dedicated studio arts, choral performance, classical literature, and public rhetoric, forming poised and articulate young leaders.`,
            principal_quote: 'The arts and humanities are not electives; they are the core disciplines that teach human beings how to feel deeply and think clearly.',
            principal_name: 'Provost & Artistic Dean',
            principal_title: 'Head of Conservatory',
            admissions_title: 'Auditions & Entrance Sittings Open',
            admissions_note: 'Auditions for instrumental, choral, and academic scholarship candidates are held by appointment throughout this term.',
            admissions_cta: 'Audition Information',
            contact_heading: `Registry & Conservatory Hall`,
            stats: [
                { value: '100%', label: 'Conservatory Masterclasses' },
                { value: '12+', label: 'Concert & Choral Ensembles' },
                { value: '98%', label: 'Advanced Placement Honours' },
                { value: '30+', label: 'Exhibition & Recital Dates' }
            ],
            programs: [
                { icon: 'fa-solid fa-music', title: 'Choral, Orchestral & Chamber Music', description: 'Vocal performance, music theory, composition, and collegiate ensemble tours.' },
                { icon: 'fa-solid fa-palette', title: 'Fine Arts Studio & Sculpture Atelier', description: 'Figure drawing, oil painting, ceramic arts, and portfolio exhibitions.' },
                { icon: 'fa-solid fa-masks-theater', title: 'Classical Drama, Rhetoric & Oratory', description: 'Stage performance, Shakespearean drama, forensics, and competitive debate.' }
            ],
            announcements: [
                { tag: 'Concert', title: 'Annual Symphony & Choral Gala Night', summary: 'Tickets and table reservations now available for our end-of-term musical showcase.' },
                { tag: 'Scholarship', title: 'Dean’s Fine Arts & Literature Fellowships', summary: 'Merit bursaries awarded to distinguished incoming student artists and performers.' }
            ]
        })
    },
    {
        id: 'nordic_minimal',
        name: 'Nordic Minimal',
        category: 'Minimalist & Architecture',
        mode: 'light',
        description: 'Clean Scandinavian architectural minimalism with generous whitespace, crisp monochrome ink, and warm amber details.',
        defaultAccent: '#D97706',
        defaultSecondaryAccent: '#4B5563',
        defaultHeroLayout: 'minimal',
        defaultRadius: 'sharp',
        defaultFontPairing: 'sans_geometric',
        swatches: ['#F9FAFB', '#111827', '#D97706'],
        previewStyle: {
            bg: '#F9FAFB',
            heroBg: '#F3F4F6',
            heroInk: '#111827',
            accent: '#D97706',
            cardBg: '#FFFFFF',
            heroAlign: 'left'
        },
        sampleContent: (schoolName) => ({
            hero_eyebrow: 'Clarity · Essential Knowledge · Modern Pedagogy',
            hero_title: `Essential learning at ${schoolName}`,
            hero_subtitle: 'A clutter-free, purposeful educational environment designed for deep concentration, critical discernment, and independent inquiry.',
            primary_cta_label: 'Access School Portal',
            secondary_cta_label: 'Our Pedagogy',
            about_heading: 'Quiet focus, purposeful learning.',
            about_text: `${schoolName} strips away distraction to focus on what matters most: exceptional teachers, meaningful inquiry, strong foundational skills, and student autonomy.`,
            principal_quote: 'True educational excellence does not require noise or excess; it requires clarity of purpose and space to think.',
            principal_name: 'Academic Coordinator',
            principal_title: 'Head of Studies',
            admissions_title: 'Admissions for Upcoming Session',
            admissions_note: 'We welcome prospective families to experience our calm, light-filled classrooms during regular weekday sessions.',
            admissions_cta: 'Schedule a Visit',
            contact_heading: `Campus Administration`,
            stats: [
                { value: '100%', label: 'Focused Study Time' },
                { value: '12:1', label: 'Average Classroom Ratio' },
                { value: '0', label: 'Unnecessary Clutter' },
                { value: '100%', label: 'Individual Progress Tracking' }
            ],
            programs: [
                { icon: 'fa-solid fa-shapes', title: 'Design Thinking & Spatial Sciences', description: 'Geometry, architectural modeling, human-centered design, and materials discovery.' },
                { icon: 'fa-solid fa-brain', title: 'Logic, Philosophy & Critical Reading', description: 'Structured analytical thinking, philosophical seminars, and text deconstruction.' },
                { icon: 'fa-solid fa-leaf', title: 'Sustainable Systems & Ecology', description: 'Renewable energy projects, circular economics, and campus sustainability.' }
            ],
            announcements: [
                { tag: 'Colloquium', title: 'Termly Student Research Presentations', summary: 'Senior students present independent thesis projects to faculty mentors and peers.' },
                { tag: 'Intake', title: 'New Cohort Applications & Interviews', summary: 'Interviews for next academic year commence next month by scheduled appointment.' }
            ]
        })
    }
];

export const CURATED_ACCENT_SWATCHES = [
    { hex: '#9A7432', name: 'Antique Gold' },
    { hex: '#1D4ED8', name: 'Royal Cobalt' },
    { hex: '#134E3A', name: 'Forest Emerald' },
    { hex: '#7C192A', name: 'Oxford Crimson' },
    { hex: '#06B6D4', name: 'Electric Cyan' },
    { hex: '#E07A5F', name: 'Terracotta Coral' },
    { hex: '#0284C7', name: 'Pacific Sky' },
    { hex: '#7E22CE', name: 'Regal Amethyst' },
    { hex: '#D97706', name: 'Architectural Amber' },
    { hex: '#1E293B', name: 'Deep Slate' },
    { hex: '#0F766E', name: 'Academic Teal' },
    { hex: '#BE185D', name: 'Vibrant Magenta' },
    { hex: '#4338CA', name: 'Indigo Lyceum' },
    { hex: '#15803D', name: 'Botanical Green' },
    { hex: '#B45309', name: 'Warm Ochre' },
    { hex: '#F3F2EE', name: 'Archival Ivory' }
];

export const CURATED_SECONDARY_SWATCHES = [
    { hex: '#F59E0B', name: 'Solar Amber' },
    { hex: '#38BDF8', name: 'Light Cyan' },
    { hex: '#81B29A', name: 'Soft Sage' },
    { hex: '#F43F5E', name: 'Rose Coral' },
    { hex: '#A855F7', name: 'Bright Violet' },
    { hex: '#10B981', name: 'Mint Emerald' },
    { hex: '#64748B', name: 'Cool Slate' },
    { hex: '#CBD5E1', name: 'Daylight Silver' }
];

export const FONT_PAIRING_OPTIONS = [
    { id: 'system', name: 'Preset Signature', sample: 'Aa Bb Cc', desc: 'Theme original pairing' },
    { id: 'serif_sans', name: 'Classic Academy', sample: 'Playfair Display', desc: 'Serif titles + clean sans body' },
    { id: 'sans_geometric', name: 'Modern Campus', sample: 'Plus Jakarta Sans', desc: 'Geometric sans titles & body' },
    { id: 'editorial_serif', name: 'Literary Editorial', sample: 'Cormorant Garamond', desc: 'Refined book serif styling' },
    { id: 'rounded_friendly', name: 'Nurturing & Friendly', sample: 'Nunito Rounded', desc: 'Warm curves for young learners' },
    { id: 'mono_tech', name: 'STEM & Technical', sample: 'JetBrains Mono', desc: 'Technical monospace headers' }
];

export const COLOR_MODE_OPTIONS = [
    { id: 'auto', label: 'Preset Mode' },
    { id: 'light', label: 'Force Light' },
    { id: 'dark', label: 'Force Dark' }
];

export const SURFACE_SHADE_OPTIONS = [
    { id: 'default', label: 'Preset Natural' },
    { id: 'pure_white', label: 'Pure White' },
    { id: 'warm_ivory', label: 'Warm Ivory' },
    { id: 'cool_slate', label: 'Cool Slate' },
    { id: 'dark_canvas', label: 'Dark Canvas' }
];

export const BORDER_RADIUS_OPTIONS = [
    { id: 'sharp', label: 'Sharp (2px)' },
    { id: 'classic', label: 'Academy (6px)' },
    { id: 'modern', label: 'Modern (12px)' },
    { id: 'curved', label: 'Curved (20px)' },
    { id: 'pill', label: 'Pill (28px)' }
];

export const HERO_LAYOUT_OPTIONS = [
    { id: 'preset', label: 'Theme Default' },
    { id: 'center', label: 'Centered Crest' },
    { id: 'split', label: 'Split Card/Photo' },
    { id: 'band', label: 'Color Band' },
    { id: 'minimal', label: 'Minimal Left' }
];

export const HERO_PATTERN_OPTIONS = [
    { id: 'none', label: 'Clean Flat' },
    { id: 'dots', label: 'Dot Matrix' },
    { id: 'grid', label: 'Blueprint Grid' },
    { id: 'stripes', label: 'Stripes' },
    { id: 'radial', label: 'Glow Mesh' }
];

export const CARD_ELEVATION_OPTIONS = [
    { id: 'subtle', label: 'Subtle Hairline' },
    { id: 'elevated', label: 'Elevated 3D' },
    { id: 'flat_border', label: 'Flat Border' },
    { id: 'glass', label: 'Frosted Glass' },
    { id: 'lifted_glow', label: 'Radiant Accent Glow' }
];

export const CARD_BORDER_STYLE_OPTIONS = [
    { id: 'default', label: 'Subtle Standard' },
    { id: 'accent_top', label: 'Top Accent Bar' },
    { id: 'accent_left', label: 'Left Accent Stripe' },
    { id: 'double', label: 'Double Border' },
    { id: 'none', label: 'Borderless Canvas' }
];

export const CARD_HOVER_OPTIONS = [
    { id: 'lift', label: 'Floating Lift (-5px)' },
    { id: 'glow', label: 'Accent Halo Glow' },
    { id: 'scale', label: 'Smooth Zoom (1.02x)' },
    { id: 'border_highlight', label: 'Accent Border Shift' },
    { id: 'none', label: 'Static Clean' }
];

export const CARD_PADDING_OPTIONS = [
    { id: 'compact', label: 'Compact (1rem)' },
    { id: 'comfortable', label: 'Balanced (1.5rem)' },
    { id: 'spacious', label: 'Spacious (2.15rem)' }
];

export const CARD_ICON_STYLE_OPTIONS = [
    { id: 'soft_circle', label: 'Soft Circle' },
    { id: 'solid_badge', label: 'Solid Badge' },
    { id: 'square_outline', label: 'Squircle Outline' },
    { id: 'minimal', label: 'Minimalist Unboxed' }
];

export const SECTION_SPACING_OPTIONS = [
    { id: 'compact', label: 'Compact (35px)' },
    { id: 'normal', label: 'Balanced (55px)' },
    { id: 'spacious', label: 'Spacious (85px)' }
];

export const SECTION_DIVIDER_OPTIONS = [
    { id: 'clean', label: 'Clean Whitespace' },
    { id: 'subtle_line', label: 'Hairline Divider' },
    { id: 'gradient_fade', label: 'Gradient Fade' },
    { id: 'pill_accent', label: 'Branded Accent Pill' }
];

export const SECTION_BG_OPTIONS = [
    { id: 'uniform', label: 'Uniform Canvas' },
    { id: 'alternating_tint', label: 'Alternating Tint' },
    { id: 'contrast_accent', label: 'Contrast Bands' }
];

export const BUTTON_STYLE_OPTIONS = [
    { id: 'solid', label: 'Solid Fill' },
    { id: 'gradient', label: 'Dual Gradient' },
    { id: 'outline', label: 'Crisp Outline' },
    { id: 'soft', label: 'Soft Tint Pill' }
];

export const BUTTON_RADIUS_OPTIONS = [
    { id: 'theme', label: 'Follow Theme' },
    { id: 'pill', label: 'Pill (999px)' },
    { id: 'rounded', label: 'Rounded (10px)' },
    { id: 'sharp', label: 'Sharp (0px)' }
];

export const HEADING_WEIGHT_OPTIONS = [
    { id: 'light', label: 'Airy Light (300)' },
    { id: 'normal', label: 'Balanced (400)' },
    { id: 'bold', label: 'Bold Standard (700)' },
    { id: 'extrabold', label: 'High Impact (800)' }
];

export const FOOTER_STYLE_OPTIONS = [
    { id: 'institutional_4col', label: '4-Column Academic' },
    { id: 'minimal_bar', label: 'Modern Single Row' },
    { id: 'contrast_dark', label: 'Contrast Anchor' }
];

export const NAVBAR_STYLE_OPTIONS = [
    { id: 'sticky_glass', label: 'Sticky Frosted' },
    { id: 'solid_brand', label: 'Solid Brand' },
    { id: 'floating_pill', label: 'Floating Pill' }
];

export const PROGRAM_ICON_OPTIONS = [
    { value: 'fa-solid fa-book-open', label: 'Book / Humanities' },
    { value: 'fa-solid fa-flask', label: 'Science Lab' },
    { value: 'fa-solid fa-microchip', label: 'STEM / Computing' },
    { value: 'fa-solid fa-graduation-cap', label: 'Graduation / Core' },
    { value: 'fa-solid fa-palette', label: 'Creative Arts' },
    { value: 'fa-solid fa-music', label: 'Music & Choir' },
    { value: 'fa-solid fa-futbol', label: 'Sports & Athletics' },
    { value: 'fa-solid fa-award', label: 'Leadership & Honors' },
    { value: 'fa-solid fa-seedling', label: 'Early Years' },
    { value: 'fa-solid fa-microscope', label: 'Research & Biology' },
    { value: 'fa-solid fa-compass', label: 'Mentorship' },
    { value: 'fa-solid fa-landmark', label: 'College Prep' },
    { value: 'fa-solid fa-scale-balanced', label: 'Debate & Ethics' },
    { value: 'fa-solid fa-atom', label: 'Physics & Math' },
    { value: 'fa-solid fa-trophy', label: 'Excellence' },
    { value: 'fa-solid fa-globe', label: 'Global Studies' },
    { value: 'fa-solid fa-code', label: 'Coding / Software' },
    { value: 'fa-solid fa-water', label: 'Marine / Eco' },
    { value: 'fa-solid fa-shapes', label: 'Design / Spatial' },
    { value: 'fa-solid fa-brain', label: 'Philosophy & Logic' }
];

const LEGACY_PRESET_MAP = {
    editorial: 'obsidian_editorial',
    classic: 'heritage_ivory',
    modern: 'modern_campus',
    community: 'emerald_scholar',
    stem: 'sapphire_polytech',
    polytech: 'sapphire_polytech',
    early: 'pastel_montessori',
    montessori: 'pastel_montessori',
    ocean: 'pacific_academy',
    pacific: 'pacific_academy',
    arts: 'regal_amethyst',
    amethyst: 'regal_amethyst',
    minimal: 'nordic_minimal',
    nordic: 'nordic_minimal'
};

export function getWebsitePreset(presetId) {
    const mapped = LEGACY_PRESET_MAP[presetId] || presetId;
    return WEBSITE_PRESETS.find((p) => p.id === mapped) || WEBSITE_PRESETS[0];
}

function sanitizeHexColor(val, fallback) {
    const str = String(val || '').trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(str) ? str : fallback;
}

function getContrastInk(hex) {
    const clean = sanitizeHexColor(hex, '#162032').replace('#', '');
    const full = clean.length === 3
        ? clean.split('').map((c) => c + c).join('')
        : clean;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.62 ? '#0B0C0E' : '#FFFFFF';
}

function isSafeImageDataUrl(val) {
    return typeof val === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val);
}

/**
 * Normalizes any tenant's website_config (including legacy 6-field configs)
 * into the full Website Builder schema with clean defaults.
 */
export function normalizeWebsiteConfig(tenant) {
    const raw = (tenant && typeof tenant.website_config === 'object' && tenant.website_config) || {};
    const schoolName = tenant?.school_name || 'Our School';
    // Legacy published sites with no preset stay on obsidian_editorial for seamless compatibility;
    // fresh sites default to heritage_ivory so schools immediately see a warm academy preset.
    const defaultPresetId = (raw.is_published && !raw.preset) ? 'obsidian_editorial' : 'heritage_ivory';
    const preset = getWebsitePreset(raw.preset || defaultPresetId);
    const sample = preset.sampleContent(schoolName);

    const rawSections = (raw.sections && typeof raw.sections === 'object') ? raw.sections : {};
    const sections = {
        show_admissions: rawSections.show_admissions !== undefined ? Boolean(rawSections.show_admissions) : true,
        show_stats: rawSections.show_stats !== undefined ? Boolean(rawSections.show_stats) : true,
        show_about: rawSections.show_about !== undefined ? Boolean(rawSections.show_about) : true,
        show_principal: rawSections.show_principal !== undefined ? Boolean(rawSections.show_principal) : true,
        show_features: rawSections.show_features !== undefined ? Boolean(rawSections.show_features) : true,
        show_programs: rawSections.show_programs !== undefined ? Boolean(rawSections.show_programs) : true,
        show_curriculum_stages: rawSections.show_curriculum_stages !== undefined ? Boolean(rawSections.show_curriculum_stages) : true,
        show_testimonials: rawSections.show_testimonials !== undefined ? Boolean(rawSections.show_testimonials) : true,
        show_announcements: rawSections.show_announcements !== undefined ? Boolean(rawSections.show_announcements) : true,
        show_contact: rawSections.show_contact !== undefined ? Boolean(rawSections.show_contact) : true
    };

    const stats = Array.isArray(raw.stats)
        ? raw.stats.slice(0, 6).map((s) => ({
            value: String(s?.value || '').trim(),
            label: String(s?.label || '').trim()
        })).filter((s) => s.value || s.label)
        : sample.stats.map((s) => ({ ...s }));

    const defaultFeatures = [
        { icon: 'fa-solid fa-flask', title: 'STEM Innovation & Labs', description: 'Advanced science discovery suites, computation clusters, and maker spaces.', badge: 'Academics' },
        { icon: 'fa-solid fa-palette', title: 'Creative Arts & Music', description: 'Dedicated studios for ceramics, fine art, orchestra, and theatrical performance.', badge: 'Culture' },
        { icon: 'fa-solid fa-futbol', title: 'Olympic Athletics Pavilion', description: 'Multi-sport indoor courts, Olympic pool, and collegiate grass pitch.', badge: 'Sports' },
        { icon: 'fa-solid fa-shield-halved', title: 'Safe & Secure Campus', description: '24/7 guarded security, biometric access, and certified pastoral support.', badge: 'Campus Life' }
    ];

    const features = Array.isArray(raw.features)
        ? raw.features.slice(0, 8).map((f) => ({
            icon: String(f?.icon || 'fa-solid fa-star').trim(),
            title: String(f?.title || '').trim(),
            description: String(f?.description || '').trim(),
            badge: String(f?.badge || '').trim()
        })).filter((f) => f.title || f.description)
        : (sample.features || defaultFeatures).map((f) => ({ ...f }));

    const programs = Array.isArray(raw.programs)
        ? raw.programs.slice(0, 8).map((p) => ({
            icon: String(p?.icon || 'fa-solid fa-book-open').trim(),
            title: String(p?.title || '').trim(),
            description: String(p?.description || '').trim()
        })).filter((p) => p.title || p.description)
        : sample.programs.map((p) => ({ ...p }));

    const defaultTestimonials = [
        { quote: 'Lobey OS provided our daughter with an intellectually challenging yet deeply caring academic environment.', author: 'Dr. Sarah Al-Mansour', role: "Parent of Class of '25", rating: 5 },
        { quote: 'The faculty here does not just teach the syllabus — they taught me how to think critically and lead with empathy.', author: 'David Okonjo', role: 'Head Prefect & Cambridge Scholar', rating: 5 }
    ];

    const testimonials = Array.isArray(raw.testimonials)
        ? raw.testimonials.slice(0, 6).map((t) => ({
            quote: String(t?.quote || '').trim(),
            author: String(t?.author || '').trim(),
            role: String(t?.role || '').trim(),
            rating: Math.max(1, Math.min(5, parseInt(t?.rating || 5, 10)))
        })).filter((t) => t.quote || t.author)
        : (sample.testimonials || defaultTestimonials).map((t) => ({ ...t }));

    const announcements = Array.isArray(raw.announcements)
        ? raw.announcements.slice(0, 6).map((a) => ({
            tag: String(a?.tag || 'Notice').trim(),
            title: String(a?.title || '').trim(),
            summary: String(a?.summary || '').trim()
        })).filter((a) => a.title || a.summary)
        : sample.announcements.map((a) => ({ ...a }));

    const sectionOrder = [];
    if (Array.isArray(raw.section_order)) {
        for (const id of raw.section_order) {
            const k = String(id || '').trim().toLowerCase();
            if (DEFAULT_WEBSITE_SECTION_ORDER.includes(k) && !sectionOrder.includes(k)) {
                sectionOrder.push(k);
            }
        }
    }
    for (const id of DEFAULT_WEBSITE_SECTION_ORDER) {
        if (!sectionOrder.includes(id)) sectionOrder.push(id);
    }

    return {
        is_published: Boolean(raw.is_published),
        preset: preset.id,
        accent_color: raw.accent_color ? sanitizeHexColor(raw.accent_color, '') : '',
        secondary_accent_color: raw.secondary_accent_color ? sanitizeHexColor(raw.secondary_accent_color, '') : '',
        color_mode: ['auto', 'light', 'dark'].includes(raw.color_mode) ? raw.color_mode : 'auto',
        surface_shade: ['default', 'pure_white', 'warm_ivory', 'cool_slate', 'dark_canvas'].includes(raw.surface_shade) ? raw.surface_shade : 'default',
        font_pairing: ['system', 'serif_sans', 'sans_geometric', 'editorial_serif', 'rounded_friendly', 'mono_tech'].includes(raw.font_pairing) ? raw.font_pairing : 'system',
        font_scale: ['compact', 'normal', 'generous'].includes(raw.font_scale) ? raw.font_scale : 'normal',
        border_radius: ['sharp', 'classic', 'modern', 'curved', 'pill'].includes(raw.border_radius) ? raw.border_radius : (preset.defaultRadius || 'classic'),
        hero_layout: ['preset', 'center', 'split', 'band', 'minimal'].includes(raw.hero_layout) ? raw.hero_layout : 'preset',
        hero_pattern: ['none', 'dots', 'grid', 'stripes', 'radial'].includes(raw.hero_pattern) ? raw.hero_pattern : 'none',
        card_elevation: ['subtle', 'elevated', 'flat', 'flat_border', 'glass', 'lifted_glow'].includes(raw.card_elevation) ? raw.card_elevation : 'subtle',
        card_border_style: ['default', 'accent_top', 'accent_left', 'double', 'none'].includes(raw.card_border_style) ? raw.card_border_style : 'default',
        card_hover_effect: ['lift', 'glow', 'scale', 'border_highlight', 'none'].includes(raw.card_hover_effect) ? raw.card_hover_effect : 'lift',
        card_padding: ['compact', 'comfortable', 'spacious'].includes(raw.card_padding) ? raw.card_padding : 'comfortable',
        card_icon_style: ['soft_circle', 'solid_badge', 'square_outline', 'minimal'].includes(raw.card_icon_style) ? raw.card_icon_style : 'soft_circle',
        section_spacing: ['compact', 'normal', 'spacious'].includes(raw.section_spacing) ? raw.section_spacing : 'normal',
        section_divider: ['clean', 'subtle_line', 'gradient_fade', 'pill_accent'].includes(raw.section_divider) ? raw.section_divider : 'clean',
        section_backgrounds: ['uniform', 'alternating_tint', 'contrast_accent'].includes(raw.section_backgrounds) ? raw.section_backgrounds : 'uniform',
        button_style: ['solid', 'gradient', 'outline', 'soft'].includes(raw.button_style) ? raw.button_style : 'solid',
        button_radius: ['theme', 'pill', 'rounded', 'sharp'].includes(raw.button_radius) ? raw.button_radius : 'theme',
        heading_weight: ['light', 'normal', 'bold', 'extrabold'].includes(raw.heading_weight) ? raw.heading_weight : 'bold',
        footer_style: ['institutional_4col', 'minimal_bar', 'contrast_dark'].includes(raw.footer_style) ? raw.footer_style : 'institutional_4col',
        navbar_style: ['sticky_glass', 'solid_brand', 'floating_pill'].includes(raw.navbar_style) ? raw.navbar_style : 'sticky_glass',
        hero_image_data_url: isSafeImageDataUrl(raw.hero_image_data_url) ? raw.hero_image_data_url : '',
        hero_eyebrow: raw.hero_eyebrow !== undefined ? String(raw.hero_eyebrow) : sample.hero_eyebrow,
        hero_title: raw.hero_title !== undefined && String(raw.hero_title).trim() !== ''
            ? String(raw.hero_title)
            : sample.hero_title,
        hero_subtitle: raw.hero_subtitle !== undefined && String(raw.hero_subtitle).trim() !== ''
            ? String(raw.hero_subtitle)
            : sample.hero_subtitle,
        primary_cta_label: raw.primary_cta_label !== undefined
            ? String(raw.primary_cta_label)
            : (raw.cta_label !== undefined ? String(raw.cta_label) : sample.primary_cta_label),
        secondary_cta_label: raw.secondary_cta_label !== undefined ? String(raw.secondary_cta_label) : sample.secondary_cta_label,
        about_heading: raw.about_heading !== undefined ? String(raw.about_heading) : sample.about_heading,
        about_text: raw.about_text !== undefined && String(raw.about_text).trim() !== ''
            ? String(raw.about_text)
            : sample.about_text,
        principal_quote: raw.principal_quote !== undefined ? String(raw.principal_quote) : sample.principal_quote,
        principal_name: raw.principal_name !== undefined ? String(raw.principal_name) : sample.principal_name,
        principal_title: raw.principal_title !== undefined ? String(raw.principal_title) : sample.principal_title,
        admissions_open: raw.admissions_open !== undefined ? Boolean(raw.admissions_open) : true,
        admissions_title: raw.admissions_title !== undefined ? String(raw.admissions_title) : sample.admissions_title,
        admissions_note: raw.admissions_note !== undefined && String(raw.admissions_note).trim() !== ''
            ? String(raw.admissions_note)
            : sample.admissions_note,
        admissions_cta: raw.admissions_cta !== undefined ? String(raw.admissions_cta) : sample.admissions_cta,
        contact_heading: raw.contact_heading !== undefined ? String(raw.contact_heading) : sample.contact_heading,
        contact_hours: raw.contact_hours !== undefined && String(raw.contact_hours).trim() !== ''
            ? String(raw.contact_hours)
            : 'Monday – Friday, 7:30 AM – 4:00 PM',
        contact_address: raw.contact_address !== undefined ? String(raw.contact_address) : '',
        contact_phone: raw.contact_phone !== undefined ? String(raw.contact_phone) : '',
        contact_email: raw.contact_email !== undefined ? String(raw.contact_email) : '',
        footer_note: raw.footer_note !== undefined ? String(raw.footer_note) : '',
        sections,
        section_order: sectionOrder,
        stats,
        features,
        programs,
        testimonials,
        announcements
    };
}

// ============================================================================
// PUBLIC SCHOOL WEBSITE RENDERER (Shared by Live Preview & Published Subdomain)
// ============================================================================
export function buildWebsiteMarkup(tenant, config, { isPreview = false, isEmbedded = false } = {}) {
    const preset = getWebsitePreset(config.preset);
    const brand = tenant.document_branding || {};
    const curr = tenant.curriculum || {};
    const stages = curr.levels?.stages || [];

    function hexToRgbStr(hex) {
        const clean = sanitizeHexColor(hex, '#1D4ED8').replace('#', '');
        const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
        const r = parseInt(full.slice(0, 2), 16) || 0;
        const g = parseInt(full.slice(2, 4), 16) || 0;
        const b = parseInt(full.slice(4, 6), 16) || 0;
        return `${r}, ${g}, ${b}`;
    }

    const effectiveAccent = sanitizeHexColor(config.accent_color, preset.defaultAccent);
    const accentInk = getContrastInk(effectiveAccent);
    const defaultSecAccent = preset.defaultSecondaryAccent || preset.swatches[2] || effectiveAccent;
    const effectiveSecAccent = sanitizeHexColor(config.secondary_accent_color, defaultSecAccent);
    const secAccentInk = getContrastInk(effectiveSecAccent);
    const accentRgb = hexToRgbStr(effectiveAccent);
    const secAccentRgb = hexToRgbStr(effectiveSecAccent);

    const address = (config.contact_address || '').trim() || brand.address || '';
    const phone = (config.contact_phone || '').trim() || brand.phone || '';
    const email = (config.contact_email || '').trim() || brand.email || '';
    const hours = (config.contact_hours || '').trim();
    const schoolName = tenant.school_name || 'School';
    const schoolInitial = schoolName.trim().charAt(0).toUpperCase() || 'S';

    const linkAttr = isEmbedded ? 'href="javascript:void(0)" data-wb-noop="1"' : 'href="/login" data-spa-link';
    const anchorAttr = (id) => (isEmbedded ? `href="javascript:void(0)" data-wb-scroll="${id}"` : `href="#${id}"`);

    const visibleStats = (config.stats || []).filter((s) => (s.value || '').trim() || (s.label || '').trim());
    const visibleFeatures = (config.features || []).filter((f) => (f.title || '').trim() || (f.description || '').trim());
    const visiblePrograms = (config.programs || []).filter((p) => (p.title || '').trim() || (p.description || '').trim());
    const visibleTestimonials = (config.testimonials || []).filter((t) => (t.quote || '').trim() || (t.author || '').trim());
    const visibleAnnouncements = (config.announcements || []).filter((a) => (a.title || '').trim() || (a.summary || '').trim());

    const showAdmissions = Boolean(config.sections?.show_admissions && config.admissions_open);
    const showStats = Boolean(config.sections?.show_stats && visibleStats.length > 0);
    const showAbout = Boolean(config.sections?.show_about);
    const showPrincipal = Boolean(config.sections?.show_principal && !isRichTextEmpty(config.principal_quote));
    const showFeatures = Boolean(config.sections?.show_features && visibleFeatures.length > 0);
    const showPrograms = Boolean(config.sections?.show_programs && (visiblePrograms.length > 0 || (config.sections?.show_curriculum_stages && stages.length > 0)));
    const showTestimonials = Boolean(config.sections?.show_testimonials && visibleTestimonials.length > 0);
    const showAnnouncements = Boolean(config.sections?.show_announcements && visibleAnnouncements.length > 0);
    const showContact = Boolean(config.sections?.show_contact);
    const mottoHtml = renderRichHtml(brand.motto || '');

    const hasHeroImage = isSafeImageDataUrl(config.hero_image_data_url);

    // Layout Architecture decision: explicit layout override or theme signature
    let heroArch = config.hero_layout;
    if (!heroArch || heroArch === 'preset') {
        if (preset.id === 'heritage_ivory' || preset.id === 'pastel_montessori') {
            heroArch = 'center';
        } else if (preset.id === 'modern_campus' || preset.id === 'crimson_prep' || preset.id === 'sapphire_polytech' || preset.id === 'regal_amethyst') {
            heroArch = 'split';
        } else if (preset.id === 'emerald_scholar' || preset.id === 'pacific_academy') {
            heroArch = 'band';
        } else {
            heroArch = 'minimal';
        }
    }
    const isCenteredHero = heroArch === 'center';
    const isSplitHero = heroArch === 'split';
    const isBandHero = heroArch === 'band';

    const crestMarkup = brand.logo_data_url
        ? `<img src="${escapeHtml(brand.logo_data_url)}" alt="${escapeHtml(schoolName)} crest" class="ss-crest-img" />`
        : `<span class="ss-crest-monogram">${escapeHtml(schoolInitial)}</span>`;

    // Render Hero according to layout architecture
    let heroHtml = '';
    if (isCenteredHero) {
        heroHtml = `
            <header class="ss-hero ss-hero--centered ${hasHeroImage ? 'ss-hero--has-image' : ''}">
                ${hasHeroImage ? `<div class="ss-hero-bg-img" style="background-image:url('${escapeHtml(config.hero_image_data_url)}');"></div>` : ''}
                <div class="ss-container ss-hero-inner">
                    <div class="ss-hero-crest-badge">${crestMarkup}</div>
                    ${config.hero_eyebrow ? `<div class="ss-eyebrow">${escapeHtml(config.hero_eyebrow)}</div>` : ''}
                    <h1 class="ss-hero-title asanshay-text-balance">${renderMorphingTextInString(config.hero_title || `Welcome to ${schoolName}`)}</h1>
                    <div class="ss-hero-subtitle ss-rich asanshay-text-pretty">${renderRichHtml(config.hero_subtitle || '')}</div>
                    <div class="ss-cta-row ss-cta-row--center">
                        <a ${linkAttr} class="ss-btn ss-btn--primary">
                            ${escapeHtml(config.primary_cta_label || 'School Portal Sign In')} <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                        </a>
                        ${config.secondary_cta_label ? `
                            <a ${anchorAttr('ss-programs')} class="ss-btn ss-btn--outline">
                                ${escapeHtml(config.secondary_cta_label)}
                            </a>
                        ` : ''}
                    </div>
                </div>
            </header>
        `;
    } else if (isSplitHero) {
        const rightVisual = hasHeroImage
            ? `
                <div class="ss-hero-media-frame">
                    <img src="${escapeHtml(config.hero_image_data_url)}" alt="${escapeHtml(schoolName)} campus" />
                    ${showAdmissions ? `
                        <div class="ss-hero-media-caption">
                            <span class="ss-dot-live"></span>
                            <span>${escapeHtml(config.admissions_title || 'Admissions Open')}</span>
                        </div>
                    ` : ''}
                </div>
            `
            : `
                <div class="ss-hero-spotlight-card">
                    <div class="ss-spotlight-head">
                        <div class="ss-spotlight-crest">${crestMarkup}</div>
                        <div>
                            <div class="ss-spotlight-label">${escapeHtml(curr.name || 'Academic Standard')}</div>
                            <div class="ss-spotlight-name">${escapeHtml(schoolName)}</div>
                        </div>
                    </div>
                    ${mottoHtml ? `<div class="ss-spotlight-motto ss-rich">"${mottoHtml}"</div>` : ''}
                    <div class="ss-spotlight-list">
                        ${(stages.length > 0 ? stages.slice(0, 4) : visiblePrograms.slice(0, 3)).map((item) => `
                            <div class="ss-spotlight-row">
                                <i class="fa-solid fa-check-circle" aria-hidden="true"></i>
                                <span>${escapeHtml(item.stage || item.title)}</span>
                                ${item.classes ? `<small>${item.classes.length} levels</small>` : ''}
                            </div>
                        `).join('')}
                    </div>
                    ${hours ? `
                        <div class="ss-spotlight-foot">
                            <i class="fa-regular fa-clock me-1" aria-hidden="true"></i> ${escapeHtml(hours)}
                        </div>
                    ` : ''}
                </div>
            `;

        heroHtml = `
            <header class="ss-hero ss-hero--split">
                <div class="ss-container ss-split-grid">
                    <div class="ss-hero-copy">
                        ${config.hero_eyebrow ? `<div class="ss-eyebrow">${escapeHtml(config.hero_eyebrow)}</div>` : ''}
                        <h1 class="ss-hero-title asanshay-text-balance">${renderMorphingTextInString(config.hero_title || `Welcome to ${schoolName}`)}</h1>
                        <div class="ss-hero-subtitle ss-rich asanshay-text-pretty">${renderRichHtml(config.hero_subtitle || '')}</div>
                        <div class="ss-cta-row">
                            <a ${linkAttr} class="ss-btn ss-btn--primary">
                                ${escapeHtml(config.primary_cta_label || 'Open Portal')} <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                            </a>
                            ${config.secondary_cta_label ? `
                                <a ${anchorAttr('ss-programs')} class="ss-btn ss-btn--outline">
                                    ${escapeHtml(config.secondary_cta_label)}
                                </a>
                            ` : ''}
                        </div>
                    </div>
                    <div class="ss-hero-aside">${rightVisual}</div>
                </div>
            </header>
        `;
    } else if (isBandHero) {
        heroHtml = `
            <header class="ss-hero ss-hero--band ${hasHeroImage ? 'ss-hero--has-image' : ''}">
                ${hasHeroImage ? `<div class="ss-hero-bg-img" style="background-image:url('${escapeHtml(config.hero_image_data_url)}');"></div>` : ''}
                <div class="ss-container ss-hero-inner">
                    <div class="ss-hero-copy-wide">
                        ${config.hero_eyebrow ? `<div class="ss-eyebrow">${escapeHtml(config.hero_eyebrow)}</div>` : ''}
                        <h1 class="ss-hero-title asanshay-text-balance">${renderMorphingTextInString(config.hero_title || `Welcome to ${schoolName}`)}</h1>
                        <div class="ss-hero-subtitle ss-rich asanshay-text-pretty">${renderRichHtml(config.hero_subtitle || '')}</div>
                        <div class="ss-cta-row">
                            <a ${linkAttr} class="ss-btn ss-btn--accent">
                                ${escapeHtml(config.primary_cta_label || 'Sign In to Portal')} <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                            </a>
                            ${config.secondary_cta_label ? `
                                <a ${anchorAttr('ss-about')} class="ss-btn ss-btn--ghost-light">
                                    ${escapeHtml(config.secondary_cta_label)}
                                </a>
                            ` : ''}
                        </div>
                    </div>
                </div>
            </header>
        `;
    } else {
        // Minimal / Obsidian Editorial signature layout
        heroHtml = `
            <header class="ss-hero ss-hero--editorial ${hasHeroImage ? 'ss-hero--has-image' : ''}">
                ${hasHeroImage ? `<div class="ss-hero-bg-img" style="background-image:url('${escapeHtml(config.hero_image_data_url)}');"></div>` : ''}
                <div class="ss-container ss-hero-inner">
                    <div class="ss-hero-copy-wide">
                        ${config.hero_eyebrow ? `<div class="ss-eyebrow">${escapeHtml(config.hero_eyebrow)}</div>` : ''}
                        <h1 class="ss-hero-title asanshay-text-balance">${renderMorphingTextInString(config.hero_title || `Welcome to ${schoolName}`)}</h1>
                        <div class="ss-hero-subtitle ss-rich asanshay-text-pretty">${renderRichHtml(config.hero_subtitle || '')}</div>
                        <div class="ss-cta-row">
                            <a ${linkAttr} class="ss-btn ss-btn--primary">
                                ${escapeHtml(config.primary_cta_label || 'Staff & Student Portal Sign In')} <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                            </a>
                            ${config.secondary_cta_label ? `
                                <a ${anchorAttr('ss-about')} class="ss-btn ss-btn--outline">
                                    ${escapeHtml(config.secondary_cta_label)}
                                </a>
                            ` : ''}
                        </div>
                    </div>
                </div>
            </header>
        `;
    }

    const renderedSectionBlocks = {
        stats: showStats ? `
            <section class="ss-stats-wrap ${isBandHero ? 'ss-stats-wrap--overlap' : ''}">
                <div class="ss-container">
                    <div class="ss-stats-bar ss-stats-cols-${Math.min(4, Math.max(2, visibleStats.length))}">
                        ${visibleStats.map((st) => `
                            <div class="ss-stat-cell">
                                <div class="ss-stat-value">${escapeHtml(st.value)}</div>
                                <div class="ss-stat-label">${escapeHtml(st.label)}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </section>
        ` : '',
        about: (showAbout || showPrincipal) ? `
            <section id="ss-about" class="ss-section">
                <div class="ss-container">
                    <div class="ss-about-grid ${showAbout && showPrincipal ? '' : 'ss-about-grid--single'}">
                        ${showAbout ? `
                            <div class="ss-about-body">
                                <div class="ss-section-kicker">About Our School</div>
                                <h2 class="ss-section-title">${escapeHtml(config.about_heading || 'Built for thoughtful learning.')}</h2>
                                <div class="ss-prose ss-rich">${renderRichHtml(config.about_text || '')}</div>
                            </div>
                        ` : ''}

                        ${showPrincipal ? `
                            <aside class="ss-principal-card">
                                <div class="ss-quote-mark" aria-hidden="true">&ldquo;</div>
                                <blockquote class="ss-quote-text ss-rich">${renderRichHtml(config.principal_quote)}</blockquote>
                                <div class="ss-quote-author">
                                    <div class="ss-quote-name">${escapeHtml(config.principal_name || 'Principal')}</div>
                                    ${config.principal_title ? `<div class="ss-quote-role">${escapeHtml(config.principal_title)}</div>` : ''}
                                </div>
                            </aside>
                        ` : ''}
                    </div>
                </div>
            </section>
        ` : '',
        features: showFeatures ? `
            <section id="ss-features" class="ss-section ss-section--features">
                <div class="ss-container">
                    <div class="ss-section-header">
                        <div>
                            <div class="ss-section-kicker">Campus Pillars &amp; Distinction</div>
                            <h2 class="ss-section-title">Why Families Choose Our School</h2>
                        </div>
                    </div>
                    <div class="ss-features-grid">
                        ${visibleFeatures.map((ft) => `
                            <article class="ss-feature-card">
                                <div class="ss-feature-top">
                                    <div class="ss-feature-icon">
                                        <i class="${escapeHtml(ft.icon || 'fa-solid fa-star')}" aria-hidden="true"></i>
                                    </div>
                                    ${ft.badge ? `<span class="ss-feature-badge">${escapeHtml(ft.badge)}</span>` : ''}
                                </div>
                                <h3 class="ss-feature-title">${escapeHtml(ft.title)}</h3>
                                <div class="ss-feature-desc ss-rich">${renderRichHtml(ft.description)}</div>
                            </article>
                        `).join('')}
                    </div>
                </div>
            </section>
        ` : '',
        programs: showPrograms ? `
            <section id="ss-programs" class="ss-section ss-section--tinted">
                <div class="ss-container">
                    <div class="ss-section-header">
                        <div>
                            <div class="ss-section-kicker">Academics &amp; Campus Life</div>
                            <h2 class="ss-section-title">Programs &amp; Learning Pillars</h2>
                        </div>
                        ${curr.name ? `<div class="ss-curriculum-pill"><i class="fa-solid fa-layer-group me-1" aria-hidden="true"></i>${escapeHtml(curr.name)}</div>` : ''}
                    </div>

                    ${visiblePrograms.length > 0 ? `
                        <div class="ss-programs-grid">
                            ${visiblePrograms.map((prog) => `
                                <article class="ss-program-card">
                                    <div class="ss-program-icon">
                                        <i class="${escapeHtml(prog.icon || 'fa-solid fa-book-open')}" aria-hidden="true"></i>
                                    </div>
                                    <h3 class="ss-program-title">${escapeHtml(prog.title)}</h3>
                                    <div class="ss-program-desc ss-rich">${renderRichHtml(prog.description)}</div>
                                </article>
                            `).join('')}
                        </div>
                    ` : ''}

                    ${(config.sections?.show_curriculum_stages && stages.length > 0) ? `
                        <div class="ss-stages-panel">
                            <div class="ss-stages-panel-head">
                                <span class="ss-section-kicker mb-0">Academic Progression</span>
                                <span class="ss-stages-count">${stages.length} School Divisions</span>
                            </div>
                            <div class="ss-stages-grid">
                                ${stages.map((st) => `
                                    <div class="ss-stage-item">
                                        <div class="ss-stage-name">${escapeHtml(st.stage)}</div>
                                        <div class="ss-stage-levels">
                                            ${(st.classes || []).slice(0, 6).map((c) => `<span>${escapeHtml(c)}</span>`).join('')}
                                            ${(st.classes || []).length > 6 ? `<span>+${st.classes.length - 6} more</span>` : ''}
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            </section>
        ` : '',
        testimonials: showTestimonials ? `
            <section id="ss-testimonials" class="ss-section ss-section--testimonials">
                <div class="ss-container">
                    <div class="ss-section-header">
                        <div>
                            <div class="ss-section-kicker">Voices of Our Community</div>
                            <h2 class="ss-section-title">What Parents &amp; Scholars Say</h2>
                        </div>
                    </div>
                    <div class="ss-testimonials-grid">
                        ${visibleTestimonials.map((t) => {
                            const initial = (t.author || 'P').charAt(0).toUpperCase();
                            const stars = Math.max(1, Math.min(5, parseInt(t.rating || 5, 10)));
                            return `
                                <article class="ss-testimonial-card">
                                    <div class="ss-testimonial-stars" aria-label="${stars} out of 5 stars">
                                        ${Array.from({ length: stars }).map(() => `<i class="fa-solid fa-star" aria-hidden="true"></i>`).join('')}
                                    </div>
                                    <blockquote class="ss-testimonial-quote ss-rich">${renderRichHtml(t.quote)}</blockquote>
                                    <div class="ss-testimonial-author-block">
                                        <div class="ss-testimonial-avatar">${escapeHtml(initial)}</div>
                                        <div>
                                            <div class="ss-testimonial-name">${escapeHtml(t.author)}</div>
                                            ${t.role ? `<div class="ss-testimonial-role">${escapeHtml(t.role)}</div>` : ''}
                                        </div>
                                    </div>
                                </article>
                            `;
                        }).join('')}
                    </div>
                </div>
            </section>
        ` : '',
        announcements: showAnnouncements ? `
            <section id="ss-news" class="ss-section">
                <div class="ss-container">
                    <div class="ss-section-header">
                        <div>
                            <div class="ss-section-kicker">Bulletin Board</div>
                            <h2 class="ss-section-title">Campus News &amp; Notices</h2>
                        </div>
                    </div>
                    <div class="ss-news-grid">
                        ${visibleAnnouncements.map((item) => `
                            <article class="ss-news-card">
                                <span class="ss-news-tag">${escapeHtml(item.tag || 'Notice')}</span>
                                <h3 class="ss-news-title">${escapeHtml(item.title)}</h3>
                                <div class="ss-news-summary ss-rich">${renderRichHtml(item.summary)}</div>
                            </article>
                        `).join('')}
                    </div>
                </div>
            </section>
        ` : '',
        contact: showContact ? `
            <section id="ss-contact" class="ss-section ss-section--contact">
                <div class="ss-container">
                    <div class="ss-contact-card">
                        <div class="ss-contact-copy">
                            <div class="ss-section-kicker">Campus &amp; Enquiries</div>
                            <h2 class="ss-section-title">${escapeHtml(config.contact_heading || `Visit ${schoolName}`)}</h2>
                            <div class="ss-contact-list">
                                ${address ? `<div><i class="fa-solid fa-location-dot" aria-hidden="true"></i><span>${escapeHtml(address)}</span></div>` : ''}
                                ${phone ? `<div><i class="fa-solid fa-phone" aria-hidden="true"></i><span>${escapeHtml(phone)}</span></div>` : ''}
                                ${email ? `<div><i class="fa-regular fa-envelope" aria-hidden="true"></i><span>${escapeHtml(email)}</span></div>` : ''}
                                ${hours ? `<div><i class="fa-regular fa-clock" aria-hidden="true"></i><span>${escapeHtml(hours)}</span></div>` : ''}
                            </div>
                        </div>
                        <div class="ss-contact-cta">
                            <a ${linkAttr} class="ss-btn ss-btn--primary">
                                Open School Portal <i class="fa-solid fa-arrow-right ms-2" aria-hidden="true"></i>
                            </a>
                            ${showAdmissions ? `<div class="ss-contact-subnote">${escapeHtml(config.admissions_title || 'Admissions Open')}</div>` : ''}
                        </div>
                    </div>
                </div>
            </section>
        ` : ''
    };
    const orderedSectionsHtml = (Array.isArray(config.section_order) ? config.section_order : DEFAULT_WEBSITE_SECTION_ORDER)
        .map((id) => renderedSectionBlocks[id] || '')
        .join('');

    const themeModifierClasses = [
        `school-site--${escapeHtml(preset.id)}`,
        config.color_mode && config.color_mode !== 'auto' ? `school-site--mode-${escapeHtml(config.color_mode)}` : '',
        config.surface_shade && config.surface_shade !== 'default' ? `school-site--shade-${escapeHtml(config.surface_shade)}` : '',
        config.font_pairing && config.font_pairing !== 'system' ? `school-site--font-${escapeHtml(config.font_pairing)}` : '',
        config.font_scale && config.font_scale !== 'normal' ? `school-site--scale-${escapeHtml(config.font_scale)}` : '',
        `school-site--radius-${escapeHtml(config.border_radius || 'classic')}`,
        `school-site--cards-${escapeHtml(config.card_elevation || 'subtle')}`,
        `school-site--card-border-${escapeHtml(config.card_border_style || 'default')}`,
        `school-site--card-hover-${escapeHtml(config.card_hover_effect || 'lift')}`,
        `school-site--card-pad-${escapeHtml(config.card_padding || 'comfortable')}`,
        `school-site--card-icon-${escapeHtml(config.card_icon_style || 'soft_circle')}`,
        `school-site--section-spacing-${escapeHtml(config.section_spacing || 'normal')}`,
        `school-site--divider-${escapeHtml(config.section_divider || 'clean')}`,
        `school-site--section-bg-${escapeHtml(config.section_backgrounds || 'uniform')}`,
        `school-site--btn-${escapeHtml(config.button_style || 'solid')}`,
        `school-site--btn-rad-${escapeHtml(config.button_radius || 'theme')}`,
        `school-site--weight-${escapeHtml(config.heading_weight || 'bold')}`,
        `school-site--nav-${escapeHtml(config.navbar_style || 'sticky_glass')}`,
        config.hero_pattern && config.hero_pattern !== 'none' ? `school-site--pattern-${escapeHtml(config.hero_pattern)}` : ''
    ].filter(Boolean).join(' ');

    const customStyleVars = `--ss-accent: ${effectiveAccent}; --ss-accent-rgb: ${accentRgb}; --ss-accent-ink: ${accentInk}; --ss-accent-sec: ${effectiveSecAccent}; --ss-accent-sec-rgb: ${secAccentRgb}; --ss-accent-sec-ink: ${secAccentInk};`;

    let footerHtml = '';
    const footerStyle = config.footer_style || 'institutional_4col';
    if (footerStyle === 'minimal_bar') {
        footerHtml = `
            <footer class="ss-footer ss-footer--minimal">
                <div class="ss-container ss-footer-inner">
                    <div>
                        &copy; ${new Date().getFullYear()} ${escapeHtml(schoolName)}.
                        ${!isRichTextEmpty(config.footer_note) ? ` <span class="ss-rich">${renderRichHtml(config.footer_note)}</span>` : ' All rights reserved.'}
                    </div>
                    <div class="ss-footer-powered">Powered by Lobey OS</div>
                </div>
            </footer>
        `;
    } else {
        const isContrastFooter = footerStyle === 'contrast_dark';
        footerHtml = `
            <footer class="ss-footer ${isContrastFooter ? 'ss-footer--contrast' : 'ss-footer--institutional'}">
                <div class="ss-container">
                    <div class="ss-footer-grid">
                        <div class="ss-footer-col">
                            <div class="d-flex align-items-center gap-2 mb-2">
                                <span class="ss-brand-mark">${crestMarkup}</span>
                                <span class="ss-brand-name fw-bold">${escapeHtml(schoolName)}</span>
                            </div>
                            ${mottoHtml ? `<div class="ss-footer-text ss-rich mb-2">"${mottoHtml}"</div>` : ''}
                            <div class="ss-footer-text">${escapeHtml(address || 'Committed to academic rigor and character excellence.')}</div>
                        </div>
                        <div class="ss-footer-col">
                            <div class="ss-footer-col-title">Quick Links</div>
                            <ul class="ss-footer-links">
                                ${showAbout ? `<li><a ${anchorAttr('ss-about')}>About Our School</a></li>` : ''}
                                ${showFeatures ? `<li><a ${anchorAttr('ss-features')}>Campus Life &amp; Pillars</a></li>` : ''}
                                ${showPrograms ? `<li><a ${anchorAttr('ss-programs')}>Academic Programs</a></li>` : ''}
                                ${showTestimonials ? `<li><a ${anchorAttr('ss-testimonials')}>Testimonials</a></li>` : ''}
                                ${showAnnouncements ? `<li><a ${anchorAttr('ss-news')}>Campus Notices</a></li>` : ''}
                            </ul>
                        </div>
                        <div class="ss-footer-col">
                            <div class="ss-footer-col-title">Portal &amp; Apply</div>
                            <ul class="ss-footer-links">
                                <li><a ${linkAttr}>Student Portal</a></li>
                                <li><a ${linkAttr}>Faculty &amp; Staff Portal</a></li>
                                <li><a ${anchorAttr('ss-contact')}>Admissions Office</a></li>
                            </ul>
                        </div>
                        <div class="ss-footer-col">
                            <div class="ss-footer-col-title">Campus Enquiries</div>
                            <div class="ss-footer-text mb-1">${phone ? `<i class="fa-solid fa-phone me-1"></i> ${escapeHtml(phone)}` : ''}</div>
                            <div class="ss-footer-text mb-2">${email ? `<i class="fa-regular fa-envelope me-1"></i> ${escapeHtml(email)}` : ''}</div>
                            ${hours ? `<div class="ss-footer-text"><small><i class="fa-regular fa-clock me-1"></i> ${escapeHtml(hours)}</small></div>` : ''}
                        </div>
                    </div>
                    <div class="ss-footer-bottom">
                        <div>
                            &copy; ${new Date().getFullYear()} ${escapeHtml(schoolName)}.
                            ${!isRichTextEmpty(config.footer_note) ? ` <span class="ss-rich">${renderRichHtml(config.footer_note)}</span>` : ' All rights reserved.'}
                        </div>
                        <div class="ss-footer-powered">Powered by Lobey OS</div>
                    </div>
                </div>
            </footer>
        `;
    }

    return `
        <div class="school-site ${themeModifierClasses}" style="${customStyleVars}">
            ${isPreview && !isEmbedded ? `
                <div class="ss-preview-bar">
                    <div class="ss-container ss-preview-bar-inner">
                        <div class="ss-preview-bar-info">
                            <span class="ss-preview-pill">Preview Mode</span>
                            <span>Preset: <strong>${escapeHtml(preset.name)}</strong> · ${config.is_published ? 'Published Live' : 'Draft (not public yet)'}</span>
                        </div>
                        <a href="/settings?tab=website" data-spa-link class="ss-preview-back">
                            <i class="fa-solid fa-arrow-left me-1" aria-hidden="true"></i> Back to Website Builder
                        </a>
                    </div>
                </div>
            ` : ''}

            ${showAdmissions ? `
                <div class="ss-announcement-strip">
                    <div class="ss-container ss-announcement-strip-inner">
                        <div class="ss-announcement-copy">
                            <span class="ss-strip-badge">${escapeHtml(config.admissions_title || 'Admissions Open')}</span>
                            <span class="ss-rich">${renderRichHtml(config.admissions_note || '')}</span>
                        </div>
                        ${config.admissions_cta ? `
                            <a ${anchorAttr('ss-contact')} class="ss-strip-link">
                                ${escapeHtml(config.admissions_cta)} <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                            </a>
                        ` : ''}
                    </div>
                </div>
            ` : ''}

            <nav class="ss-nav">
                <div class="ss-container ss-nav-inner">
                    <a ${isEmbedded ? 'href="javascript:void(0)" data-wb-noop="1"' : 'href="/" data-spa-link'} class="ss-brand">
                        <span class="ss-brand-mark">${crestMarkup}</span>
                        <span class="ss-brand-text">
                            <span class="ss-brand-name">${escapeHtml(schoolName)}</span>
                            ${mottoHtml ? `<span class="ss-brand-motto ss-rich">${mottoHtml}</span>` : ''}
                        </span>
                    </a>

                    <div class="ss-nav-links">
                        ${showAbout ? `<a ${anchorAttr('ss-about')} class="ss-nav-link">About</a>` : ''}
                        ${showFeatures ? `<a ${anchorAttr('ss-features')} class="ss-nav-link">Pillars</a>` : ''}
                        ${showPrograms ? `<a ${anchorAttr('ss-programs')} class="ss-nav-link">Academics</a>` : ''}
                        ${showTestimonials ? `<a ${anchorAttr('ss-testimonials')} class="ss-nav-link">Voices</a>` : ''}
                        ${showAnnouncements ? `<a ${anchorAttr('ss-news')} class="ss-nav-link">News</a>` : ''}
                        ${showContact ? `<a ${anchorAttr('ss-contact')} class="ss-nav-link">Contact</a>` : ''}
                        <a ${linkAttr} class="ss-btn ss-btn--nav">
                            Portal Sign In <i class="fa-solid fa-arrow-right ms-1" aria-hidden="true"></i>
                        </a>
                    </div>
                </div>
            </nav>

            <main id="school-main" class="ss-main">
                ${heroHtml}
                ${orderedSectionsHtml}
            </main>

            ${footerHtml}
        </div>
    `;
}


export function renderPublishedSchoolWebsite(root, tenant, isPreview = false, { onBindLinks = null } = {}) {
    document.body.classList.remove('os-authenticated-shell');
    document.body.classList.add('school-public-site');

    const config = normalizeWebsiteConfig(tenant);
    root.innerHTML = `
        <a href="#school-main" class="skip-link">Skip to content</a>
        ${buildWebsiteMarkup(tenant, config, { isPreview, isEmbedded: false })}
    `;

    onBindLinks?.();
}

// ============================================================================
// IMAGE COMPRESSION HELPER (Hero Banner Uploads)
// ============================================================================
function compressHeroImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read selected image file.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
            img.onload = () => {
                const maxW = 1280;
                const maxH = 720;
                let { width, height } = img;
                const scale = Math.min(1, maxW / width, maxH / height);
                width = Math.max(1, Math.round(width * scale));
                height = Math.max(1, Math.round(height * scale));

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
                resolve(dataUrl);
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

// ============================================================================
// INTERACTIVE WEBSITE BUILDER STUDIO (Settings -> Public Website Setup)
// ============================================================================
// ============================================================================
// WEBSITE BUILDER STUDIO (Settings -> Public Website)
//
// Replaces renderWebsiteBuilder in website.js. Keep this file next to website.js.
// Imports only names website.js already exports, so no changes to website.js
// are needed beyond deleting its old renderWebsiteBuilder.
// ============================================================================

const PREVIEW_DEBOUNCE_MS = 120;
const LIMITS = { stats: 6, features: 8, programs: 8, testimonials: 6, announcements: 6 };

const TABS = [
    { id: 'theme', label: 'Theme', icon: 'fa-swatchbook' },
    { id: 'hero', label: 'Hero & story', icon: 'fa-pen-nib' },
    { id: 'cards', label: 'Cards', icon: 'fa-shapes' },
    { id: 'layout', label: 'Layout', icon: 'fa-bars-staggered' },
    { id: 'contact', label: 'News & contact', icon: 'fa-bullhorn' }
];

const THEME_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'classic', label: 'Classic' },
    { id: 'contemporary', label: 'Contemporary' },
    { id: 'stem', label: 'STEM' },
    { id: 'montessori', label: 'Early years' },
    { id: 'arts', label: 'Arts' },
    { id: 'minimalist', label: 'Minimal' }
];

const FILTER_TERMS = {
    stem: ['stem', 'tech'],
    montessori: ['montessori', 'early'],
    arts: ['arts', 'lyceum', 'conservatory'],
    minimalist: ['minimal', 'architecture'],
    classic: ['classic', 'heritage', 'honors'],
    contemporary: ['contemporary', 'campus', 'coastal', 'collegiate']
};

const TEXT_SIZE_OPTIONS = [
    { id: 'compact', label: 'Compact' },
    { id: 'normal', label: 'Standard' },
    { id: 'generous', label: 'Generous' }
];

// Section toggles, in the same order as the normalizer's section_order.
const SECTION_LABELS = {
    stats: { key: 'show_stats', label: 'Highlights' },
    about: { key: 'show_about', label: 'About' },
    features: { key: 'show_features', label: 'Pillars' },
    programs: { key: 'show_programs', label: 'Programmes' },
    testimonials: { key: 'show_testimonials', label: 'Testimonials' },
    announcements: { key: 'show_announcements', label: 'News & notices' },
    contact: { key: 'show_contact', label: 'Contact card' }
};

const REPEATERS = {
    stats: {
        noun: 'Metric', max: LIMITS.stats, addLabel: 'Add metric', addId: 'stats',
        make: () => ({ value: '100%', label: 'Key achievement' })
    },
    features: {
        noun: 'Pillar', max: LIMITS.features, addLabel: 'Add pillar', addId: 'features',
        make: () => ({ icon: 'fa-solid fa-award', badge: 'Distinction', title: 'New campus strength', description: 'Describe what makes this facility or area stand out.' })
    },
    programs: {
        noun: 'Programme', max: LIMITS.programs, addLabel: 'Add programme', addId: 'programs',
        make: () => ({ icon: 'fa-solid fa-book-open', title: 'New programme', description: 'Describe the course of study or faculty approach.' })
    },
    testimonials: {
        noun: 'Quote', max: LIMITS.testimonials, addLabel: 'Add quote', addId: 'testimonials',
        make: () => ({ quote: 'Share a short quote from a parent, student or alumnus.', author: 'Name', role: 'Class of 2026', rating: 5 })
    },
    announcements: {
        noun: 'Notice', max: LIMITS.announcements, addLabel: 'Add notice', addId: 'announcements',
        make: () => ({ tag: 'Update', title: 'New campus announcement', summary: 'Share term dates, events or admissions reminders.' })
    }
};

function presetMatchesFilter(preset, filter) {
    if (filter === 'all') return true;
    const text = `${preset.category} ${preset.name} ${preset.description}`.toLowerCase();
    return (FILTER_TERMS[filter] || []).some((term) => text.includes(term));
}

function sameHex(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

// ----------------------------------------------------------------------------
// Markup helpers. Pure functions that return strings.
// ----------------------------------------------------------------------------
const section = (title, body, note = '') => `
    <section class="wb-section">
        <header class="wb-section__head">
            <h3 class="wb-section__title">${escapeHtml(title)}</h3>
            ${note ? `<p class="wb-section__note">${escapeHtml(note)}</p>` : ''}
        </header>
        <div class="wb-section__body">${body}</div>
    </section>`;

const emptyState = (text) => `<p class="wb-empty">${escapeHtml(text)}</p>`;

const field = (label, id, value, placeholder = '', hint = '') => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <input type="text" class="wb-input" data-field="${escapeHtml(id)}"
            value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}" />
        ${hint ? `<span class="wb-field__hint">${escapeHtml(hint)}</span>` : ''}
    </label>`;

const listInput = (list, idx, prop, value, placeholder, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <input type="text" class="wb-input" data-list="${list}" data-idx="${idx}" data-prop="${prop}"
            value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}" />
    </label>`;

const listArea = (list, idx, prop, value, placeholder, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <textarea class="wb-input wb-input--area" rows="2" data-list="${list}" data-idx="${idx}" data-prop="${prop}"
            placeholder="${escapeHtml(placeholder)}">${escapeHtml(value || '')}</textarea>
    </label>`;

const listSelect = (list, idx, prop, value, options, label) => `
    <label class="wb-field">
        <span class="wb-field__label">${escapeHtml(label)}</span>
        <select class="wb-input" data-list="${list}" data-idx="${idx}" data-prop="${prop}">
            ${options.map((o) => `<option value="${escapeHtml(o.value ?? o)}" ${(o.value ?? o) === value ? 'selected' : ''}>${escapeHtml(o.label ?? o)}</option>`).join('')}
        </select>
    </label>`;

// Repeater item shell: drag handle, fields, and a menu button that opens the shared openMenu.
const repeatItem = (list, idx, noun, body, tall = true) => `
    <div class="lobey-sort-item wb-item ${tall ? 'wb-item--tall' : ''}" data-sort-item data-sort-index="${idx}">
        <button type="button" class="lobey-drag-handle wb-grip" data-drag-handle aria-label="Drag ${escapeHtml(noun)} ${idx + 1}">
            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
        </button>
        <div class="wb-item__fields">${body}</div>
        <button type="button" class="wb-icon-btn" data-menu-list="${list}" data-menu-idx="${idx}"
            aria-label="${escapeHtml(noun)} options" aria-haspopup="menu">
            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
        </button>
    </div>`;

const repeatHeader = (title, note, addId, addLabel, count, max) => `
    <div class="wb-rep__head">
        <div>
            <h3 class="wb-section__title">${escapeHtml(title)}</h3>
            <p class="wb-section__note">${escapeHtml(note)}</p>
        </div>
        <button type="button" class="wb-btn wb-btn--ghost" data-add="${addId}" ${count >= max ? 'disabled' : ''}>
            ${escapeHtml(addLabel)}<span class="wb-count">${count}/${max}</span>
        </button>
    </div>`;

// ----------------------------------------------------------------------------
// Main studio
// ----------------------------------------------------------------------------
export function renderWebsiteBuilder(bodyEl, tenant, { onTenantUpdated = null, refreshTenantCache = null } = {}) {
    const draft = normalizeWebsiteConfig(tenant);
    let savedSnapshot = JSON.stringify(draft);
    let activePanel = 'theme';
    let themeFilter = 'all';
    let previewViewport = 'desktop';
    let previewTimer = 0;
    let confirmTimer = 0;
    let armedAction = null;
    let choices = {};          // key -> options, rebuilt on each panel render
    let activePanelEditors = [];
    let closeFullscreen = null;

    const isDirty = () => JSON.stringify(draft) !== savedSnapshot;
    const preset = () => getWebsitePreset(draft.preset);
    const presetSecondary = () => {
        const p = preset();
        return p.defaultSecondaryAccent || p.swatches[2] || p.defaultAccent;
    };

    // ------------------------------------------------------------------
    // Refresh: chrome and preview update without rebuilding the panel,
    // so typing never loses focus.
    // ------------------------------------------------------------------
    function updateDirtyIndicator() {
        const dirty = bodyEl.querySelector('[data-wb="dirty"]');
        if (dirty) dirty.hidden = !isDirty();

        const status = bodyEl.querySelector('[data-wb="status"]');
        if (status) {
            status.textContent = draft.is_published ? 'Live' : 'Draft';
            status.dataset.state = draft.is_published ? 'live' : 'draft';
        }

        const presetName = bodyEl.querySelector('[data-wb="preset-name"]');
        if (presetName) presetName.textContent = preset().name;

        const badgeSlot = bodyEl.querySelector('#wb-preview-badge');
        if (badgeSlot) {
            badgeSlot.innerHTML = renderWindowBadge({
                id: 'wb-preview-preset-badge',
                label: preset().name,
                dots: false,
                pip: true,
                status: draft.is_published ? 'live' : '',
                variant: 'glass'
            });
        }
    }

    function schedulePreviewRefresh() {
        updateDirtyIndicator();
        clearTimeout(previewTimer);
        previewTimer = setTimeout(refreshPreviewNow, PREVIEW_DEBOUNCE_MS);
    }

    function refreshPreviewNow() {
        const host = bodyEl.querySelector('#wb-live-preview-host');
        if (!host) return;
        const stage = bodyEl.querySelector('#wb-preview-stage');
        const scrollTop = stage ? stage.scrollTop : 0;

        host.innerHTML = buildWebsiteMarkup(tenant, draft, { isEmbedded: true });
        bindPreviewAnchors(host);
        if (stage) stage.scrollTop = scrollTop;
        updateDirtyIndicator();
    }

    function bindPreviewAnchors(root) {
        root.querySelectorAll('[data-wb-scroll]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                const target = root.querySelector(`#${CSS.escape(el.dataset.wbScroll)}`);
                target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    }

    // ------------------------------------------------------------------
    // Two-click confirmation for destructive actions such as sample copy.
    // ------------------------------------------------------------------
    function armThen(id, btn, armedLabel, run) {
        if (armedAction === id) {
            clearTimeout(confirmTimer);
            armedAction = null;
            run();
            return;
        }
        const idleLabel = btn.textContent;
        armedAction = id;
        btn.textContent = armedLabel;
        btn.classList.add('is-armed');
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => {
            armedAction = null;
            btn.classList.remove('is-armed');
            btn.textContent = idleLabel;
        }, 3500);
    }

    // ------------------------------------------------------------------
    // Choice control: segmented for 2-3 options, menu trigger for 4+.
    // Every choice maps straight onto a draft field named by `key`.
    // ------------------------------------------------------------------
    function choice(label, key, options) {
        const current = draft[key];
        choices[key] = options;
        const selected = options.find((o) => o.id === current) || options[0];

        const control = options.length <= 3
            ? `<div class="wb-seg" role="radiogroup" aria-label="${escapeHtml(label)}">
                ${options.map((o) => `
                    <button type="button" role="radio" aria-checked="${o.id === current}"
                        class="wb-seg__item ${o.id === current ? 'is-on' : ''}"
                        data-choice-key="${key}" data-choice-id="${escapeHtml(o.id)}">${escapeHtml(o.label)}</button>`).join('')}
               </div>`
            : `<button type="button" class="wb-select" data-choice-key="${key}" data-choice-menu
                    aria-haspopup="menu" aria-expanded="false" aria-label="${escapeHtml(label)}: ${escapeHtml(selected.label)}">
                    <span class="wb-select__value">${escapeHtml(selected.label)}</span>
                    <i class="fa-solid fa-chevron-down wb-select__chevron" aria-hidden="true"></i>
               </button>`;

        return `<div class="wb-row"><span class="wb-field__label">${escapeHtml(label)}</span>${control}</div>`;
    }

    // ------------------------------------------------------------------
    // Theme tab
    // ------------------------------------------------------------------
    function colourRow(label, key, swatches, rawValue, fallback) {
        const isCustom = Boolean(rawValue);
        const current = rawValue || fallback;
        return `
            <div class="wb-colour">
                <div class="wb-colour__head">
                    <span class="wb-field__label">${escapeHtml(label)}</span>
                    ${isCustom
                        ? `<button type="button" class="wb-link" data-reset-colour="${key}">Use theme default</button>`
                        : `<span class="wb-field__hint">Theme default</span>`}
                </div>
                <div class="wb-swatches">
                    <label class="wb-swatch-picker" title="Custom ${escapeHtml(label.toLowerCase())} colour">
                        <input type="color" id="wb-${key}-picker" value="${escapeHtml(current)}"
                            aria-label="Custom ${escapeHtml(label.toLowerCase())} colour" />
                    </label>
                    ${swatches.map((sw) => `
                        <button type="button" class="wb-swatch ${sameHex(current, sw.hex) ? 'is-on' : ''}"
                            data-colour-key="${key}" data-hex="${sw.hex}" style="background:${sw.hex}"
                            title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"
                            aria-pressed="${sameHex(current, sw.hex)}"></button>`).join('')}
                </div>
            </div>`;
    }

    function renderThemeTab() {
        const p = preset();
        const renderMiniPresetCard = (item) => {
                const ps = item.previewStyle;
                const selected = draft.preset === item.id;
                return `
                    <button type="button" class="wb-theme ${selected ? 'is-selected' : ''}" data-preset-id="${escapeHtml(item.id)}"
                        aria-pressed="${selected}" aria-label="${escapeHtml(item.name)} theme">
                        <span class="wb-theme__swatch" style="background:${ps.bg}">
                            <span class="wb-theme__bar" style="background:${ps.heroBg}"></span>
                            <span class="wb-theme__ink" style="background:${ps.heroInk}"></span>
                            <span class="wb-theme__dot" style="background:${ps.accent}"></span>
                        </span>
                        <span class="wb-theme__name">${escapeHtml(item.name)}</span>
                        <span class="wb-theme__cat">${escapeHtml(item.category)}</span>
                    </button>`;
        };
        const presetCards = WEBSITE_PRESETS
            .filter((item) => presetMatchesFilter(item, themeFilter))
            .map(renderMiniPresetCard)
            .join('');

        const filters = THEME_FILTERS.map((c) => `
            <button type="button" class="wb-chip ${themeFilter === c.id ? 'is-on' : ''}" data-filter="${c.id}"
                aria-pressed="${themeFilter === c.id}">${escapeHtml(c.label)}</button>`).join('');

        const fonts = FONT_PAIRING_OPTIONS.map((o) => `
            <button type="button" class="wb-font ${draft.font_pairing === o.id ? 'is-selected' : ''}"
                data-font="${o.id}" aria-pressed="${draft.font_pairing === o.id}">
                <span class="wb-font__sample wb-font--${o.id}">${escapeHtml(o.sample)}</span>
                <span class="wb-font__name">${escapeHtml(o.name)}</span>
                <span class="wb-font__desc">${escapeHtml(o.desc)}</span>
            </button>`).join('');

        return `
            ${section('Theme', `
                <div class="wb-chips" aria-label="Theme categories">${filters}</div>
                <div class="wb-theme-grid">${presetCards || emptyState('No themes in this category.')}</div>
                <div class="wb-callout">
                    <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <span>${escapeHtml(p.description)}</span>
                    </div>
                    <button type="button" class="wb-btn wb-btn--ghost" id="wb-sample-copy" data-idle-label="Load sample copy">
                        Load sample copy
                    </button>
                </div>
            `, 'Start from a theme, then adjust anything below.')}

            ${section('Colour', `
                ${colourRow('Primary', 'accent', CURATED_ACCENT_SWATCHES, draft.accent_color, p.defaultAccent)}
                ${colourRow('Secondary', 'secondary', CURATED_SECONDARY_SWATCHES, draft.secondary_accent_color, presetSecondary())}
                ${choice('Contrast', 'color_mode', COLOR_MODE_OPTIONS)}
                ${choice('Surface', 'surface_shade', SURFACE_SHADE_OPTIONS)}
            `)}

            ${section('Typography', `
                <div class="wb-fonts">${fonts}</div>
                ${choice('Text size', 'font_scale', TEXT_SIZE_OPTIONS)}
                ${choice('Headings', 'heading_weight', HEADING_WEIGHT_OPTIONS)}
            `)}

            ${section('Shape & buttons', `
                ${choice('Corners', 'border_radius', BORDER_RADIUS_OPTIONS)}
                ${choice('Button style', 'button_style', BUTTON_STYLE_OPTIONS)}
                ${choice('Button shape', 'button_radius', BUTTON_RADIUS_OPTIONS)}
            `)}

            ${section('Cards', `
                ${choice('Depth', 'card_elevation', CARD_ELEVATION_OPTIONS)}
                ${choice('Border', 'card_border_style', CARD_BORDER_STYLE_OPTIONS)}
                ${choice('Hover', 'card_hover_effect', CARD_HOVER_OPTIONS)}
                ${choice('Padding', 'card_padding', CARD_PADDING_OPTIONS)}
                ${choice('Icons', 'card_icon_style', CARD_ICON_STYLE_OPTIONS)}
            `)}

            ${section('Rhythm & chrome', `
                ${choice('Spacing', 'section_spacing', SECTION_SPACING_OPTIONS)}
                ${choice('Dividers', 'section_divider', SECTION_DIVIDER_OPTIONS)}
                ${choice('Backgrounds', 'section_backgrounds', SECTION_BG_OPTIONS)}
                ${choice('Navigation', 'navbar_style', NAVBAR_STYLE_OPTIONS)}
                ${choice('Footer', 'footer_style', FOOTER_STYLE_OPTIONS)}
                <div class="wb-reset">
                    <span class="wb-field__hint">Resets colour, type, shape and card styling to this theme's defaults.</span>
                    ${renderLongPressButton({
                        id: 'wb-reset-theme',
                        label: 'Hold to reset',
                        icon: 'rotate-left',
                        durationMs: 1200,
                        variant: 'warning',
                        title: 'Hold for 1.2 seconds to reset theme styling'
                    })}
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Hero & story tab
    // ------------------------------------------------------------------
    function renderHeroTab() {
        const photo = draft.hero_image_data_url
            ? `<img src="${escapeHtml(draft.hero_image_data_url)}" alt="Current cover photo" />`
            : `<i class="fa-regular fa-image" aria-hidden="true"></i>`;

        return `
            ${section('Layout', `
                ${choice('Arrangement', 'hero_layout', HERO_LAYOUT_OPTIONS)}
                ${choice('Texture', 'hero_pattern', HERO_PATTERN_OPTIONS)}
            `)}

            ${section('Cover photo', `
                <div class="wb-drop" id="wb-hero-drop" tabindex="0" role="button" aria-label="Upload cover photo">
                    <input type="file" id="wb-hero-file" accept="image/png,image/jpeg,image/webp" hidden />
                    <div class="wb-drop__thumb">${photo}</div>
                    <div class="wb-drop__text">
                        <span>${draft.hero_image_data_url ? 'Cover photo added' : 'Drop a photo or click to choose'}</span>
                        <span class="wb-field__hint">PNG, JPG or WebP. Resized automatically.</span>
                    </div>
                    ${draft.hero_image_data_url
                        ? `<button type="button" class="wb-btn wb-btn--ghost" id="wb-hero-remove">Remove</button>`
                        : ''}
                </div>
            `)}

            ${section('Headline', `
                ${field('Eyebrow label', 'hero_eyebrow', draft.hero_eyebrow, 'e.g. Est. 1998 · Excellence and character')}
                ${field('Headline', 'hero_title', draft.hero_title, 'e.g. Welcome to St Jude’s Academy', 'Required')}
                <div class="wb-field">
                    <span class="wb-field__label">Mission statement</span>
                    <div id="wb-rte-hero-subtitle"></div>
                </div>
                <div class="wb-grid-2">
                    ${field('Primary button', 'primary_cta_label', draft.primary_cta_label, 'School portal sign in')}
                    ${field('Secondary button', 'secondary_cta_label', draft.secondary_cta_label, 'Explore academics')}
                </div>
            `)}

            ${section('About', `
                ${field('About heading', 'about_heading', draft.about_heading, 'Rooted in tradition, prepared for tomorrow.')}
                <div class="wb-field">
                    <span class="wb-field__label">Story and values</span>
                    <div id="wb-rte-about-text"></div>
                </div>
            `)}

            ${section('Head of school', `
                <div class="wb-field">
                    <span class="wb-field__label">Welcome message</span>
                    <div id="wb-rte-principal-quote"></div>
                </div>
                <div class="wb-grid-2">
                    ${field('Name', 'principal_name', draft.principal_name, 'Dr Grace Danjuma')}
                    ${field('Title', 'principal_title', draft.principal_title, 'Head of school')}
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Cards tab: repeaters
    // ------------------------------------------------------------------
    function renderCardsTab() {
        const statRows = draft.stats.map((st, idx) => repeatItem('stats', idx, 'metric', `
            <div class="wb-grid-stat">
                ${listInput('stats', idx, 'value', st.value, '99%', 'Value')}
                ${listInput('stats', idx, 'label', st.label, 'University placement rate', 'Label')}
            </div>`, false)).join('');

        const featureRows = draft.features.map((ft, idx) => repeatItem('features', idx, 'pillar', `
            <div class="wb-grid-3">
                ${listSelect('features', idx, 'icon', ft.icon, PROGRAM_ICON_OPTIONS, 'Icon')}
                ${listInput('features', idx, 'badge', ft.badge, 'STEM', 'Tag')}
                ${listInput('features', idx, 'title', ft.title, 'Olympic athletics pavilion', 'Title')}
            </div>
            ${listArea('features', idx, 'description', ft.description, 'One or two sentences about this facility or strength.', 'Description')}`)).join('');

        const programRows = draft.programs.map((p, idx) => repeatItem('programs', idx, 'programme', `
            <div class="wb-grid-2">
                ${listSelect('programs', idx, 'icon', p.icon, PROGRAM_ICON_OPTIONS, 'Icon')}
                ${listInput('programs', idx, 'title', p.title, 'Programme title', 'Title')}
            </div>
            ${listArea('programs', idx, 'description', p.description, 'What students learn here.', 'Description')}`)).join('');

        const quoteRows = draft.testimonials.map((t, idx) => repeatItem('testimonials', idx, 'quote', `
            ${listArea('testimonials', idx, 'quote', t.quote, 'What does this family say?', 'Quote')}
            <div class="wb-grid-3">
                ${listInput('testimonials', idx, 'author', t.author, 'Dr Sarah Al-Mansour', 'Name')}
                ${listInput('testimonials', idx, 'role', t.role, 'Parent, Class of 2025', 'Role')}
                <label class="wb-field">
                    <span class="wb-field__label">Stars</span>
                    <select class="wb-input" data-list="testimonials" data-idx="${idx}" data-prop="rating">
                        ${[5, 4, 3].map((n) => `<option value="${n}" ${t.rating === n ? 'selected' : ''}>${n} stars</option>`).join('')}
                    </select>
                </label>
            </div>`)).join('');

        return `
            ${section('Metrics', `
                ${repeatHeader('Highlight metrics', 'Shown in a bar under the hero. Drag to reorder.', 'stats', 'Add metric', draft.stats.length, LIMITS.stats)}
                <div class="lobey-sortable-list wb-list" data-sortable="stats">${statRows || emptyState('No metrics yet.')}</div>
            `)}
            ${section('Pillars', `
                ${repeatHeader('Campus pillars', 'Facilities and strengths families care about.', 'features', 'Add pillar', draft.features.length, LIMITS.features)}
                <div class="lobey-sortable-list wb-list" data-sortable="features">${featureRows || emptyState('No pillars yet.')}</div>
            `)}
            ${section('Programmes', `
                ${repeatHeader('Academic programmes', 'Subjects, divisions and departments.', 'programs', 'Add programme', draft.programs.length, LIMITS.programs)}
                <label class="wb-toggle">
                    <input type="checkbox" id="wb-show-stages" ${draft.sections.show_curriculum_stages ? 'checked' : ''} />
                    <span>Include the curriculum stages panel</span>
                </label>
                <div class="lobey-sortable-list wb-list" data-sortable="programs">${programRows || emptyState('No programmes yet.')}</div>
            `)}
            ${section('Testimonials', `
                ${repeatHeader('Voices', 'Quotes from parents, alumni and scholars.', 'testimonials', 'Add quote', draft.testimonials.length, LIMITS.testimonials)}
                <div class="lobey-sortable-list wb-list" data-sortable="testimonials">${quoteRows || emptyState('No quotes yet.')}</div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Layout tab
    // ------------------------------------------------------------------
    function renderLayoutTab() {
        const order = draft.section_order;
        const rows = order.map((id, idx) => {
            const meta = SECTION_LABELS[id];
            if (!meta) return '';
            const on = Boolean(draft.sections[meta.key]);
            return `
                <div class="lobey-sort-item wb-item wb-item--slim ${on ? '' : 'is-off'}" data-sort-item data-sort-index="${idx}">
                    <button type="button" class="lobey-drag-handle wb-grip" data-drag-handle aria-label="Drag ${escapeHtml(meta.label)}">
                        <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                    </button>
                    <span class="wb-item__label">${escapeHtml(meta.label)}</span>
                    <button type="button" class="wb-icon-btn" data-move="section_order" data-idx="${idx}" data-dir="-1"
                        ${idx === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(meta.label)} up">
                        <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="wb-icon-btn" data-move="section_order" data-idx="${idx}" data-dir="1"
                        ${idx === order.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(meta.label)} down">
                        <i class="fa-solid fa-arrow-down" aria-hidden="true"></i>
                    </button>
                    <label class="wb-switch">
                        <input type="checkbox" data-section-key="${meta.key}" ${on ? 'checked' : ''}
                            aria-label="Show ${escapeHtml(meta.label)}" />
                        <span></span>
                    </label>
                </div>`;
        }).join('');

        const toggle = (key, label, on) => `
            <div class="lobey-sort-item wb-item wb-item--slim ${on ? '' : 'is-off'}">
                <span class="wb-item__label">${escapeHtml(label)}</span>
                <label class="wb-switch">
                    <input type="checkbox" data-section-key="${key}" ${on ? 'checked' : ''} aria-label="Show ${escapeHtml(label)}" />
                    <span></span>
                </label>
            </div>`;

        return `
            ${section('Sections', `
                <div class="lobey-sortable-list wb-list" data-sortable="section_order" id="wb-section-list">${rows}</div>
            `, 'Drag or use the arrows to reorder. Switch off anything you don’t need.')}
            ${section('Extras', `
                ${toggle('show_admissions', 'Admissions banner', draft.sections.show_admissions)}
                ${toggle('show_principal', 'Head of school welcome', draft.sections.show_principal)}
                ${toggle('admissions_open', 'Admissions are open', draft.admissions_open)}
            `)}`;
    }

    // ------------------------------------------------------------------
    // News & contact tab
    // ------------------------------------------------------------------
    function renderContactTab() {
        const newsRows = draft.announcements.map((item, idx) => repeatItem('announcements', idx, 'notice', `
            <div class="wb-grid-3">
                ${listInput('announcements', idx, 'tag', item.tag, 'Admissions', 'Tag')}
                <label class="wb-field wb-field--span2">
                    <span class="wb-field__label">Headline</span>
                    <input type="text" class="wb-input" data-list="announcements" data-idx="${idx}" data-prop="title"
                        value="${escapeHtml(item.title)}" placeholder="Entrance assessment registration open" />
                </label>
            </div>
            <div class="wb-field">
                <span class="wb-field__label">Details</span>
                <div class="wb-rte-host" data-news-rte="${idx}"></div>
            </div>`)).join('');

        return `
            ${section('Notices', `
                ${repeatHeader('Campus news', 'Shown on the bulletin board. Drag to reorder.', 'announcements', 'Add notice', draft.announcements.length, LIMITS.announcements)}
                <div class="lobey-sortable-list wb-list" data-sortable="announcements">${newsRows || emptyState('No notices yet.')}</div>
            `)}

            ${section('Admissions', `
                ${field('Headline', 'admissions_title', draft.admissions_title, 'Admissions open for 2026/2027')}
                <div class="wb-field">
                    <span class="wb-field__label">Notice details</span>
                    <div id="wb-rte-admissions-note"></div>
                </div>
                ${field('Button label', 'admissions_cta', draft.admissions_cta, 'Apply for enrolment')}
            `)}

            ${section('Contact', `
                ${field('Heading', 'contact_heading', draft.contact_heading, 'Visit our campus')}
                ${field('Opening hours', 'contact_hours', draft.contact_hours, 'Monday – Friday, 7:30 AM – 4:00 PM')}
                ${field('Address', 'contact_address', draft.contact_address, 'Leave blank to use school branding')}
                <div class="wb-grid-2">
                    ${field('Phone', 'contact_phone', draft.contact_phone, 'Leave blank to use branding')}
                    ${field('Email', 'contact_email', draft.contact_email, 'Leave blank to use branding')}
                </div>
                <div class="wb-field">
                    <span class="wb-field__label">Footer note</span>
                    <div id="wb-rte-footer-note"></div>
                </div>
            `)}`;
    }

    // ------------------------------------------------------------------
    // Panel render and binding. Tab changes and structural edits rebuild
    // the panel; keystrokes never do.
    // ------------------------------------------------------------------
    function destroyPanelEditors() {
        activePanelEditors.forEach((ed) => ed?.destroy?.());
        activePanelEditors = [];
    }

    function renderEditorPanel() {
        const panel = bodyEl.querySelector('#wb-panel');
        if (!panel) return;

        destroyPanelEditors();
        choices = {};

        bodyEl.querySelectorAll('[data-tab]').forEach((btn) => {
            const on = btn.dataset.tab === activePanel;
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-selected', String(on));
            btn.tabIndex = on ? 0 : -1;
        });

        const renderers = {
            theme: renderThemeTab,
            hero: renderHeroTab,
            cards: renderCardsTab,
            layout: renderLayoutTab,
            contact: renderContactTab
        };
        panel.innerHTML = renderers[activePanel]();
        panel.scrollTop = 0;
        bindDirectFields(panel);
        mountEditors(panel);
    }

    function bindDirectFields(panel) {
        // Free-text fields
        panel.querySelectorAll('[data-field]').forEach((el) => {
            el.addEventListener('input', () => {
                draft[el.dataset.field] = el.value;
                schedulePreviewRefresh();
            });
        });

        // List inputs (metrics, pillars, programmes, quotes, notices)
        panel.querySelectorAll('[data-list][data-prop]').forEach((el) => {
            const handler = () => {
                const item = draft[el.dataset.list]?.[Number(el.dataset.idx)];
                if (!item) return;
                item[el.dataset.prop] = el.dataset.prop === 'rating' ? parseInt(el.value, 10) : el.value;
                schedulePreviewRefresh();
            };
            el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', handler);
        });

        // Choices: segmented buttons update in place, menus open openMenu
        panel.querySelectorAll('[data-choice-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.choiceKey;
                draft[key] = btn.dataset.choiceId;
                btn.parentElement.querySelectorAll('.wb-seg__item').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-on', on);
                    b.setAttribute('aria-checked', String(on));
                });
                schedulePreviewRefresh();
            });
        });

        panel.querySelectorAll('[data-choice-menu]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.choiceKey;
                openMenu({
                    trigger: btn,
                    width: Math.max(btn.offsetWidth, 220),
                    items: choices[key].map((o) => ({
                        label: o.label,
                        icon: o.id === draft[key] ? 'check' : 'minus',
                        onSelect: () => {
                            draft[key] = o.id;
                            const selVal = btn.querySelector('.wb-select__value'); if (selVal) selVal.textContent = o.label;
                            schedulePreviewRefresh();
                        }
                    }))
                });
            });
        });

        // Theme filter and theme cards
        panel.querySelectorAll('[data-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                themeFilter = btn.dataset.filter;
                renderEditorPanel();
            });
        });

        panel.querySelectorAll('[data-preset-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextId = btn.dataset.presetId;
                if (draft.preset === nextId) return;
                const next = getWebsitePreset(nextId);
                draft.preset = nextId;
                if (next.defaultRadius) draft.border_radius = next.defaultRadius;
                if (next.defaultFontPairing) draft.font_pairing = next.defaultFontPairing;
                if (next.defaultHeroLayout) draft.hero_layout = next.defaultHeroLayout;
                renderEditorPanel();
                refreshPreviewNow();
            });
        });

        panel.querySelectorAll('[data-font]').forEach((btn) => {
            btn.addEventListener('click', () => {
                draft.font_pairing = btn.dataset.font;
                panel.querySelectorAll('[data-font]').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-selected', on);
                    b.setAttribute('aria-pressed', String(on));
                });
                schedulePreviewRefresh();
            });
        });

        // Colour
        panel.querySelectorAll('[data-colour-key]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (btn.dataset.colourKey === 'accent') draft.accent_color = btn.dataset.hex;
                else draft.secondary_accent_color = btn.dataset.hex;
                renderEditorPanel();
                refreshPreviewNow();
            });
        });
        panel.querySelectorAll('[data-reset-colour]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (btn.dataset.resetColour === 'accent') draft.accent_color = '';
                else draft.secondary_accent_color = '';
                renderEditorPanel();
                refreshPreviewNow();
            });
        });
        panel.querySelector('#wb-accent-picker')?.addEventListener('input', (e) => {
            draft.accent_color = e.target.value;
            schedulePreviewRefresh();
        });
        panel.querySelector('#wb-secondary-picker')?.addEventListener('input', (e) => {
            draft.secondary_accent_color = e.target.value;
            schedulePreviewRefresh();
        });

        // Destructive actions need a second click
        panel.querySelector('#wb-sample-copy')?.addEventListener('click', (e) => {
            armThen('sample', e.currentTarget, 'Click again to replace', loadSampleCopy);
        });
        const reset = panel.querySelector('#wb-reset-theme');
        if (reset) bindLongPressButton(reset, resetThemeStyling);

        // Section toggles, arrow moves and sortable lists
        panel.querySelectorAll('[data-section-key]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const key = chk.dataset.sectionKey;
                if (key === 'admissions_open') draft.admissions_open = chk.checked;
                else draft.sections[key] = chk.checked;
                chk.closest('.wb-item')?.classList.toggle('is-off', !chk.checked);
                schedulePreviewRefresh();
            });
        });

        panel.querySelectorAll('[data-move]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.idx);
                const to = idx + Number(btn.dataset.dir);
                if (to < 0 || to >= draft.section_order.length) return;
                arrayMove(draft.section_order, idx, to);
                renderEditorPanel();
                schedulePreviewRefresh();
            });
        });

        panel.querySelector('#wb-show-stages')?.addEventListener('change', (e) => {
            draft.sections.show_curriculum_stages = e.target.checked;
            schedulePreviewRefresh();
        });

        panel.querySelectorAll('[data-sortable]').forEach((root) => {
            const key = root.dataset.sortable;
            bindSortableList(root, {
                onReorder: (from, to) => {
                    arrayMove(draft[key], from, to);
                    renderEditorPanel();
                    schedulePreviewRefresh();
                }
            });
        });

        // Repeaters: add, and the per-item menu
        panel.querySelectorAll('[data-add]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.add;
                const spec = REPEATERS[key];
                if (!spec || draft[key].length >= spec.max) return;
                draft[key].push(spec.make());
                renderEditorPanel();
                schedulePreviewRefresh();
                bodyEl.querySelector(`[data-list="${key}"][data-idx="${draft[key].length - 1}"]`)?.focus();
            });
        });

        panel.querySelectorAll('[data-menu-list]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.menuList;
                const idx = Number(btn.dataset.menuIdx);
                const arr = draft[key];
                const noun = REPEATERS[key]?.noun || 'Item';
                openMenu({
                    trigger: btn,
                    width: 190,
                    items: [
                        { label: 'Move up', icon: 'arrow-up', disabled: idx === 0,
                            onSelect: () => { arrayMove(arr, idx, idx - 1); renderEditorPanel(); schedulePreviewRefresh(); } },
                        { label: 'Move down', icon: 'arrow-down', disabled: idx === arr.length - 1,
                            onSelect: () => { arrayMove(arr, idx, idx + 1); renderEditorPanel(); schedulePreviewRefresh(); } },
                        { type: 'divider' },
                        { label: `Remove ${noun.toLowerCase()}`, icon: 'trash-can', danger: true,
                            onSelect: () => { arr.splice(idx, 1); renderEditorPanel(); schedulePreviewRefresh(); } }
                    ]
                });
            });
        });

        // Cover photo
        const drop = panel.querySelector('#wb-hero-drop');
        const input = panel.querySelector('#wb-hero-file');
        if (drop && input) {
            bindFileDropzone(drop, {
                inputEl: input,
                acceptMime: ['image/png', 'image/jpeg', 'image/webp'],
                maxBytes: 900000,
                onFileAccepted: (file, dataUrl) => {
                    draft.hero_image_data_url = dataUrl;
                    renderEditorPanel();
                    schedulePreviewRefresh();
                },
                onError: (msg) => toast.warning('Photo not added', msg)
            });
        }
        panel.querySelector('#wb-hero-remove')?.addEventListener('click', (e) => {
            e.stopPropagation();
            draft.hero_image_data_url = '';
            renderEditorPanel();
            schedulePreviewRefresh();
        });

    }

    // Rich-text activePanelEditors own their DOM. They report changes and never trigger a rebuild.
    function mountEditors(panel) {
        const mount = (selector, opts) => {
            const host = panel.querySelector(selector);
            if (host) activePanelEditors.push(mountRichTextEditor(host, opts));
        };

        mount('#wb-rte-hero-subtitle', {
            value: draft.hero_subtitle, preset: 'compact', minHeight: '72px',
            placeholder: 'Share your school mission or tagline…', ariaLabel: 'Mission statement',
            onChange: (html) => { draft.hero_subtitle = html; schedulePreviewRefresh(); }
        });
        mount('#wb-rte-about-text', {
            value: draft.about_text, preset: 'full', minHeight: '148px',
            placeholder: 'Tell families about your history, values and academic culture…', ariaLabel: 'Story and values',
            onChange: (html) => { draft.about_text = html; schedulePreviewRefresh(); }
        });
        mount('#wb-rte-principal-quote', {
            value: draft.principal_quote, preset: 'full', minHeight: '112px',
            placeholder: 'A short welcome from school leadership…', ariaLabel: 'Welcome message',
            onChange: (html) => { draft.principal_quote = html; schedulePreviewRefresh(); }
        });
        mount('#wb-rte-admissions-note', {
            value: draft.admissions_note, preset: 'compact', minHeight: '68px',
            placeholder: 'Dates, requirements or how to book a tour…', ariaLabel: 'Admissions notice',
            onChange: (html) => { draft.admissions_note = html; schedulePreviewRefresh(); }
        });
        mount('#wb-rte-footer-note', {
            value: draft.footer_note, preset: 'inline', minHeight: '42px',
            placeholder: 'Accredited member · All rights reserved', ariaLabel: 'Footer note',
            onChange: (html) => { draft.footer_note = html; schedulePreviewRefresh(); }
        });

        panel.querySelectorAll('[data-news-rte]').forEach((host) => {
            const idx = Number(host.dataset.newsRte);
            const item = draft.announcements[idx];
            if (!item) return;
            activePanelEditors.push(mountRichTextEditor(host, {
                value: item.summary, preset: 'compact', minHeight: '72px',
                placeholder: 'Brief details…', ariaLabel: `Notice ${idx + 1} details`,
                onChange: (html) => { item.summary = html; schedulePreviewRefresh(); }
            }));
        });
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------
    function loadSampleCopy() {
        const sample = preset().sampleContent(tenant.school_name || 'Our School');
        Object.assign(draft, {
            hero_eyebrow: sample.hero_eyebrow,
            hero_title: sample.hero_title,
            hero_subtitle: sample.hero_subtitle,
            primary_cta_label: sample.primary_cta_label,
            secondary_cta_label: sample.secondary_cta_label,
            about_heading: sample.about_heading,
            about_text: sample.about_text,
            principal_quote: sample.principal_quote,
            principal_name: sample.principal_name,
            principal_title: sample.principal_title,
            admissions_title: sample.admissions_title,
            admissions_note: sample.admissions_note,
            admissions_cta: sample.admissions_cta,
            contact_heading: sample.contact_heading,
            stats: sample.stats.map((s) => ({ ...s })),
            features: (sample.features || []).map((f) => ({ ...f })),
            programs: sample.programs.map((p) => ({ ...p })),
            testimonials: (sample.testimonials || []).map((t) => ({ ...t })),
            announcements: sample.announcements.map((a) => ({ ...a }))
        });
        renderEditorPanel();
        refreshPreviewNow();
        toast.info('Sample copy loaded', `Replaced the text with copy for ${preset().name}.`);
    }

    function resetThemeStyling() {
        const p = preset();
        Object.assign(draft, {
            accent_color: '',
            secondary_accent_color: '',
            color_mode: 'auto',
            surface_shade: 'default',
            font_pairing: p.defaultFontPairing || 'system',
            font_scale: 'normal',
            heading_weight: 'bold',
            border_radius: p.defaultRadius || 'classic',
            card_elevation: 'subtle',
            card_border_style: 'default',
            card_hover_effect: 'lift',
            card_padding: 'comfortable',
            card_icon_style: 'soft_circle',
            section_spacing: 'normal',
            section_divider: 'clean',
            section_backgrounds: 'uniform',
            button_style: 'solid',
            button_radius: 'theme',
            navbar_style: 'sticky_glass',
            footer_style: 'institutional_4col'
        });
        renderEditorPanel();
        refreshPreviewNow();
        toast.info('Theme reset', 'Styling is back to this theme’s defaults.');
    }

    async function saveWebsiteConfig(saveBtn) {
        if (!draft.hero_title.trim()) {
            toast.warning('Headline required', 'Add a headline before saving.');
            activePanel = 'hero';
            renderEditorPanel();
            return;
        }

        setButtonLoading(saveBtn, true, draft.is_published ? 'Publishing…' : 'Saving…');
        try {
            const payload = {
                ...draft,
                stats: draft.stats.filter((s) => s.value.trim() || s.label.trim()),
                features: draft.features.filter((f) => f.title.trim() || f.description.trim()),
                programs: draft.programs.filter((p) => p.title.trim() || p.description.trim()),
                testimonials: draft.testimonials.filter((t) => t.quote.trim() || t.author.trim()),
                announcements: draft.announcements.filter((a) => a.title.trim() || a.summary.trim())
            };

            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ website_config: payload })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Could not save website settings.');
            }

            if (refreshTenantCache) await refreshTenantCache(tenant);
            else tenant.website_config = payload;

            savedSnapshot = JSON.stringify(draft);
            onTenantUpdated?.(tenant);
            updateDirtyIndicator();
            triggerMicroBurst(saveBtn);

            toast.success(
                draft.is_published ? 'Website published' : 'Draft saved',
                draft.is_published
                    ? `${preset().name} is live at ${tenant.subdomain}.${tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local'}.`
                    : `${preset().name} is saved and hidden until you publish.`
            );
        } catch (err) {
            toast.error('Save failed', err.message);
        } finally {
            setButtonLoading(saveBtn, false);
        }
    }

    // ------------------------------------------------------------------
    // Fullscreen preview (kept). Escape closes and returns focus.
    // ------------------------------------------------------------------
    function openFullscreenPreview(trigger) {
        if (closeFullscreen) return;

        const overlay = document.createElement('div');
        overlay.className = 'wb-fs';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Full-screen website preview');
        overlay.innerHTML = `
            <div class="wb-fs__bar">
                <div class="wb-fs__title">
                    <span class="wb-status" data-state="${draft.is_published ? 'live' : 'draft'}">${draft.is_published ? 'Live' : 'Draft'}</span>
                    <span class="wb-fs__name">${escapeHtml(preset().name)} · ${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}</span>
                    ${isDirty() ? `<span class="wb-fs__dirty">Unsaved changes</span>` : ''}
                </div>
                <div class="wb-fs__actions">
                    <div class="wb-seg" role="radiogroup" aria-label="Preview size">
                        <button type="button" role="radio" data-fs-vp="desktop" aria-checked="${previewViewport === 'desktop'}"
                            class="wb-seg__item ${previewViewport === 'desktop' ? 'is-on' : ''}">
                            <i class="fa-solid fa-desktop" aria-hidden="true"></i> Desktop
                        </button>
                        <button type="button" role="radio" data-fs-vp="mobile" aria-checked="${previewViewport === 'mobile'}"
                            class="wb-seg__item ${previewViewport === 'mobile' ? 'is-on' : ''}">
                            <i class="fa-solid fa-mobile-screen" aria-hidden="true"></i> Mobile
                        </button>
                    </div>
                    <button type="button" class="wb-btn wb-btn--primary" id="wb-fs-close">Close</button>
                </div>
            </div>
            <div class="wb-fs__stage">
                <div class="wb-fs__frame ${previewViewport === 'mobile' ? 'is-mobile' : ''}" id="wb-fs-frame">
                    ${buildWebsiteMarkup(tenant, draft, { isEmbedded: true })}
                </div>
            </div>`;

        document.body.appendChild(overlay);
        const frame = overlay.querySelector('#wb-fs-frame');
        bindPreviewAnchors(frame);

        const close = () => {
            document.removeEventListener('keydown', onKey);
            overlay.remove();
            closeFullscreen = null;
            trigger?.focus?.();
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        closeFullscreen = close;

        overlay.querySelector('#wb-fs-close').addEventListener('click', close);
        overlay.querySelector('#wb-fs-close').focus();

        overlay.querySelectorAll('[data-fs-vp]').forEach((btn) => {
            btn.addEventListener('click', () => {
                setViewport(btn.dataset.fsVp);
                overlay.querySelectorAll('[data-fs-vp]').forEach((b) => {
                    const on = b === btn;
                    b.classList.toggle('is-on', on);
                    b.setAttribute('aria-checked', String(on));
                });
                frame.classList.toggle('is-mobile', previewViewport === 'mobile');
            });
        });
    }

    function setViewport(viewport) {
        previewViewport = viewport;
        bodyEl.querySelectorAll('[data-vp]').forEach((b) => {
            const on = b.dataset.vp === viewport;
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-checked', String(on));
        });
        bodyEl.querySelector('#wb-live-preview-host')?.classList.toggle('is-mobile', viewport === 'mobile');
    }

    // ------------------------------------------------------------------
    // Shell
    // ------------------------------------------------------------------
    bodyEl.innerHTML = `
        <div class="wb">
            <header class="wb-top">
                <div class="wb-top__title">
                    <h2 class="wb-h2">Website</h2>
                    <span class="wb-status" data-wb="status" data-state="${draft.is_published ? 'live' : 'draft'}">${draft.is_published ? 'Live' : 'Draft'}</span>
                    <span class="wb-dirty" data-wb="dirty" hidden>Unsaved changes</span>
                </div>
                <div class="wb-top__actions">
                    <label class="wb-toggle wb-toggle--inline">
                        <input type="checkbox" id="wbPublishSwitch" ${draft.is_published ? 'checked' : ''} />
                        <span>Publish</span>
                    </label>
                    <button type="button" class="wb-btn wb-btn--ghost" id="wb-open-fullscreen">Full preview</button>
                    <button type="button" class="wb-btn wb-btn--primary" id="wb-save-btn">Save</button>
                </div>
            </header>

            <div class="wb-body">
                <div class="wb-controls">
                    <nav class="wb-tabs" role="tablist" aria-label="Website sections">
                        ${TABS.map((t) => `
                            <button type="button" role="tab" class="wb-tab" data-tab="${t.id}"
                                aria-selected="${activePanel === t.id}" tabindex="${activePanel === t.id ? 0 : -1}">
                                <i class="fa-solid ${t.icon}" aria-hidden="true"></i><span>${escapeHtml(t.label)}</span>
                            </button>`).join('')}
                    </nav>
                    <div class="wb-panel" id="wb-panel" role="tabpanel"></div>
                </div>

                <div class="wb-preview">
                    <div class="wb-preview__bar">
                        <span class="wb-preview__url">${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}</span>
                        <span class="wb-preview__preset" data-wb="preset-name">${escapeHtml(preset().name)}</span>
                        <span id="wb-preview-badge"></span>
                        <div class="wb-seg" role="radiogroup" aria-label="Preview size">
                            <button type="button" role="radio" class="wb-seg__item is-on" data-vp="desktop" aria-checked="true" aria-label="Desktop preview">
                                <i class="fa-solid fa-desktop" aria-hidden="true"></i>
                            </button>
                            <button type="button" role="radio" class="wb-seg__item" data-vp="mobile" aria-checked="false" aria-label="Mobile preview">
                                <i class="fa-solid fa-mobile-screen" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>
                    <div class="wb-preview__stage" id="wb-preview-stage">
                        <div class="wb-preview__frame" id="wb-live-preview-host"></div>
                    </div>
                </div>
            </div>
        </div>`;

    // Shell bindings
    bodyEl.querySelector('#wbPublishSwitch')?.addEventListener('change', (e) => {
        draft.is_published = e.target.checked;
        schedulePreviewRefresh();
    });
    bodyEl.querySelector('#wb-open-fullscreen')?.addEventListener('click', (e) => openFullscreenPreview(e.currentTarget));
    bodyEl.querySelector('#wb-save-btn')?.addEventListener('click', (e) => saveWebsiteConfig(e.currentTarget));

    bodyEl.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            activePanel = btn.dataset.tab;
            renderEditorPanel();
        });
    });

    // Arrow keys move between tabs (WAI-ARIA tabs pattern)
    bodyEl.querySelector('.wb-tabs')?.addEventListener('keydown', (e) => {
        const ids = TABS.map((t) => t.id);
        const i = ids.indexOf(activePanel);
        const next = {
            ArrowRight: ids[(i + 1) % ids.length],
            ArrowLeft: ids[(i - 1 + ids.length) % ids.length],
            Home: ids[0],
            End: ids[ids.length - 1]
        }[e.key];
        if (!next) return;
        e.preventDefault();
        activePanel = next;
        renderEditorPanel();
        bodyEl.querySelector(`[data-tab="${next}"]`)?.focus();
    });

    bodyEl.querySelectorAll('[data-vp]').forEach((btn) => {
        btn.addEventListener('click', () => setViewport(btn.dataset.vp));
    });

    // Ctrl/Cmd+S saves while the studio is mounted
    const onSaveShortcut = (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && bodyEl.isConnected) {
            e.preventDefault();
            bodyEl.querySelector('#wb-save-btn')?.click();
        }
    };
    document.addEventListener('keydown', onSaveShortcut);

    // Warn before leaving with unsaved changes
    const onBeforeUnload = (e) => {
        if (!bodyEl.isConnected) {
            window.removeEventListener('beforeunload', onBeforeUnload);
            return;
        }
        if (isDirty()) {
            e.preventDefault();
            e.returnValue = '';
        }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    renderEditorPanel();
    refreshPreviewNow();

    // Teardown for route changes
    return () => {
        clearTimeout(previewTimer);
        clearTimeout(confirmTimer);
        destroyPanelEditors();
        closeFullscreen?.();
        document.removeEventListener('keydown', onSaveShortcut);
        window.removeEventListener('beforeunload', onBeforeUnload);
    };
}