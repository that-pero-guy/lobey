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

// Lazily load Website Builder display font families only when Website Studio or a school site renders
(function ensureWebsiteBuilderFonts() {
    if (typeof document === 'undefined' || document.getElementById('lobey-wb-fonts')) return;
    const link = document.createElement('link');
    link.id = 'lobey-wb-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Instrument+Serif:ital@0;1&family=Nunito:wght@400;600;700&family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,400&display=swap';
    document.head.appendChild(link);
})();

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
            hero_eyebrow: 'Est. Academic Tradition \u00b7 Excellence & Character',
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
        category: 'Contemporary K-12',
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
            hero_eyebrow: 'Accredited K-12 Learning Community',
            hero_title: `Future-ready learning at ${schoolName}`,
            hero_subtitle: 'Empowering students with modern STEM laboratories, creative studios, and personalized academic guidance in a welcoming campus.',
            primary_cta_label: 'Open Portal',
            secondary_cta_label: 'Our Programs',
            about_heading: 'Active, student-centered learning.',
            about_text: `At ${schoolName}, every classroom is designed around curiosity, collaboration, and measurable academic mastery\u2014supported by real-time parent communication and dedicated educators.`,
            principal_quote: 'When students feel known, challenged, and supported every day, remarkable academic growth follows naturally.',
            principal_name: 'School Leadership Team',
            principal_title: 'Principal & Academic Dean',
            admissions_title: 'Now Enrolling \u2014 New Academic Session',
            admissions_note: 'Discover our classrooms, meet our teachers, and begin your child\'s admission assessment with our Registrar.',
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
            hero_eyebrow: 'Nurturing Minds \u00b7 Growing Leaders',
            hero_title: `Where every learner thrives at ${schoolName}`,
            hero_subtitle: 'A vibrant, supportive school environment blending strong foundational literacy, outdoor discovery, and purposeful academics.',
            primary_cta_label: 'Sign In to Portal',
            secondary_cta_label: 'Discover Campus',
            about_heading: 'A campus built around belonging and curiosity.',
            about_text: `At ${schoolName}, we nurture confident learners through strong teacher-family partnerships, serene learning spaces, and balanced emphasis on academics, arts, and character.`,
            principal_quote: 'Every child carries unique potential; our calling is to provide the soil, discipline, and encouragement for it to flourish.',
            principal_name: 'Head of School',
            principal_title: `${schoolName} Leadership`,
            admissions_title: 'Applications Open \u2014 Join Our Community',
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
                { tag: 'Admissions', title: 'Sibling & Early Entry Applications', summary: 'Priority placement slots are open for the upcoming session\u2014contact the office for details.' }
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
            principal_quote: 'Excellence is a daily habit\u2014cultivated through clear expectations, attentive teaching, and pride in honest work.',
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
                { tag: 'Honors', title: 'Termly Dean\'s List & Academic Commendations', summary: 'Celebrating top-performing scholars across every division at our end-of-term assembly.' }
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
            hero_subtitle: 'Fostering tomorrow\'s inventors, computational thinkers, and scientific pioneers through research-grade laboratories and project mentorship.',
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
            hero_eyebrow: 'Nurturing Wonder \u00b7 Sensory & Whole-Child Growth',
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
            hero_eyebrow: 'Classical Lyceum \u00b7 Conservatory of Arts & Letters',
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
                { tag: 'Scholarship', title: 'Dean\'s Fine Arts & Literature Fellowships', summary: 'Merit bursaries awarded to distinguished incoming student artists and performers.' }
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
            hero_eyebrow: 'Clarity \u00b7 Essential Knowledge \u00b7 Modern Pedagogy',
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

export function getWebsitePreset(presetId) {
    return WEBSITE_PRESETS.find((p) => p.id === presetId) || WEBSITE_PRESETS[0];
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
    const preset = getWebsitePreset(raw.preset || 'heritage_ivory');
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
        { quote: 'The faculty here does not just teach the syllabus \u2014 they taught me how to think critically and lead with empathy.', author: 'David Okonjo', role: 'Head Prefect & Cambridge Scholar', rating: 5 }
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
            : 'Monday - Friday, 7:30 AM - 4:00 PM',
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
                            <span>Preset: <strong>${escapeHtml(preset.name)}</strong> \u00b7 ${config.is_published ? 'Published Live' : 'Draft (not public yet)'}</span>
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
export function renderWebsiteBuilder(bodyEl, tenant, { onTenantUpdated = null, refreshTenantCache = null } = {}) {
    const draft = normalizeWebsiteConfig(tenant);
    let savedSnapshot = JSON.stringify(draft);
    let activePanel = 'design'; // 'design' | 'hero' | 'cards' | 'layout' | 'contact'
    let previewViewport = 'desktop'; // 'desktop' | 'mobile'
    let activePresetCategory = 'all';
    let previewDebounceTimer = null;
    let activePanelEditors = [];

    function destroyPanelEditors() {
        activePanelEditors.forEach((ed) => ed?.destroy?.());
        activePanelEditors = [];
    }

    function isDirty() {
        return JSON.stringify(draft) !== savedSnapshot;
    }

    function updateDirtyIndicator() {
        const badge = bodyEl.querySelector('#wb-dirty-badge');
        if (badge) {
            badge.classList.toggle('d-none', !isDirty());
        }
        const statusDot = bodyEl.querySelector('#wb-publish-pill');
        if (statusDot) {
            statusDot.textContent = draft.is_published ? 'Published Live' : 'Draft Mode';
            statusDot.classList.toggle('wb-status-live', draft.is_published);
        }
    }

    function refreshPreviewNow() {
        const previewHost = bodyEl.querySelector('#wb-live-preview-host');
        if (!previewHost) return;
        const preset = getWebsitePreset(draft.preset);
        const presetBadge = bodyEl.querySelector('#wb-preview-preset-badge .asanshay-window-badge-label') || bodyEl.querySelector('#wb-preview-preset-name');
        if (presetBadge) presetBadge.textContent = preset.name;

        previewHost.innerHTML = buildWebsiteMarkup(tenant, draft, { isPreview: false, isEmbedded: true });

        // Auto-initialize Asanshay components inside preview (morphing text, badges, reveals)
        initShadcnAsanshay(previewHost);

        // Enable smooth in-preview section scrolling when clicking nav links inside preview
        previewHost.querySelectorAll('[data-wb-scroll]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                const targetId = el.dataset.wbScroll;
                const target = previewHost.querySelector(`#${CSS.escape(targetId)}`);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
        updateDirtyIndicator();
    }

    function schedulePreviewRefresh() {
        updateDirtyIndicator();
        clearTimeout(previewDebounceTimer);
        previewDebounceTimer = setTimeout(refreshPreviewNow, 90);
    }

    function openFullscreenPreview() {
        const preset = getWebsitePreset(draft.preset);
        const overlay = document.createElement('div');
        overlay.className = 'wb-fullscreen-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Full-screen Website Preview');
        overlay.innerHTML = `
            <div class="wb-fullscreen-bar">
                <div class="d-flex align-items-center gap-2 min-w-0">
                    <span class="wb-status-pill ${draft.is_published ? 'wb-status-live' : ''}">${draft.is_published ? 'Published' : 'Draft Preview'}</span>
                    <span class="small text-white fw-medium text-truncate">${escapeHtml(preset.name)} \u2014 ${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}</span>
                    ${isDirty() ? `<span class="badge bg-warning bg-opacity-25 text-warning border border-warning border-opacity-25">Unsaved changes</span>` : ''}
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" class="btn btn-ghost-minimal btn-sm" id="wb-fs-desktop">
                        <i class="fa-solid fa-desktop me-1" aria-hidden="true"></i>Desktop
                    </button>
                    <button type="button" class="btn btn-ghost-minimal btn-sm" id="wb-fs-mobile">
                        <i class="fa-solid fa-mobile-screen me-1" aria-hidden="true"></i>Mobile
                    </button>
                    <button type="button" class="btn btn-primary-minimal btn-sm" id="wb-fs-close">
                        Close Preview <i class="fa-solid fa-xmark ms-1" aria-hidden="true"></i>
                    </button>
                </div>
            </div>
            <div class="wb-fullscreen-stage" id="wb-fs-stage">
                <div class="wb-fullscreen-frame" id="wb-fs-frame">
                    ${buildWebsiteMarkup(tenant, draft, { isPreview: false, isEmbedded: true })}
                </div>
            </div>
        `;

        document.body.appendChild(overlay);
        const frame = overlay.querySelector('#wb-fs-frame');
        if (frame) initShadcnAsanshay(frame);

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') close();
        };
        document.addEventListener('keydown', onKey);

        overlay.querySelector('#wb-fs-close')?.addEventListener('click', close);
        overlay.querySelector('#wb-fs-desktop')?.addEventListener('click', () => frame?.classList.remove('is-mobile'));
        overlay.querySelector('#wb-fs-mobile')?.addEventListener('click', () => frame?.classList.add('is-mobile'));
        overlay.querySelectorAll('[data-wb-scroll]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                const target = frame?.querySelector(`#${CSS.escape(el.dataset.wbScroll)}`);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    }

    async function saveWebsiteConfig(saveBtn) {
        if (!draft.hero_title.trim()) {
            toast.warning('Headline required', 'Please enter a Homepage Headline before saving.');
            activePanel = 'hero';
            renderEditorPanel();
            return;
        }

        setButtonLoading(saveBtn, true, draft.is_published ? 'Publishing...' : 'Saving...');
        try {
            const payload = {
                ...draft,
                stats: (draft.stats || []).filter((s) => s.value.trim() || s.label.trim()),
                features: (draft.features || []).filter((f) => f.title.trim() || f.description.trim()),
                programs: (draft.programs || []).filter((p) => p.title.trim() || p.description.trim()),
                testimonials: (draft.testimonials || []).filter((t) => t.quote.trim() || t.author.trim()),
                announcements: (draft.announcements || []).filter((a) => a.title.trim() || a.summary.trim())
            };

            const res = await fetch('/api/v1/settings/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ website_config: payload })
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || 'Could not save website settings.');
            }

            if (refreshTenantCache) {
                await refreshTenantCache(tenant);
            } else {
                tenant.website_config = payload;
            }
            savedSnapshot = JSON.stringify(draft);
            onTenantUpdated?.(tenant);
            updateDirtyIndicator();

            const activePreset = getWebsitePreset(draft.preset);
            triggerMicroBurst(saveBtn);
            toast.success(
                draft.is_published ? 'Public website published' : 'Website draft saved',
                draft.is_published
                    ? `${activePreset.name} is now live at ${tenant.subdomain}.${tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local'}.`
                    : `${activePreset.name} draft saved (currently hidden; root redirects to /login).`
            );
        } catch (err) {
            toast.error('Save failed', err.message);
        } finally {
            setButtonLoading(saveBtn, false);
        }
    }

    function renderMiniPresetCard(preset) {
        const isSelected = draft.preset === preset.id;
        const ps = preset.previewStyle;
        const modeLabel = preset.mode === 'dark' ? 'Dark' : 'Light';

        return `
            <button type="button" class="wb-preset-card ${isSelected ? 'selected' : ''}" data-preset-id="${escapeHtml(preset.id)}">
                <div class="wb-preset-thumb" style="background:${ps.bg};">
                    <div class="wb-thumb-nav" style="background:${ps.heroBg}; border-bottom:1px solid ${preset.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'};">
                        <span class="wb-thumb-dot" style="background:${ps.accent};"></span>
                        <span class="wb-thumb-bar" style="background:${ps.heroInk}; opacity:0.55; width:34%;"></span>
                        <span class="wb-thumb-pill" style="background:${ps.accent}; margin-left:auto;"></span>
                    </div>
                    <div class="wb-thumb-hero wb-thumb-hero--${ps.heroAlign}" style="background:${ps.heroBg};">
                        <div class="wb-thumb-lines">
                            <span class="wb-thumb-line" style="background:${ps.heroInk}; width:72%; height:5px;"></span>
                            <span class="wb-thumb-line" style="background:${ps.heroInk}; opacity:0.45; width:54%; height:3px;"></span>
                            <span class="wb-thumb-btn" style="background:${ps.accent};"></span>
                        </div>
                        ${ps.heroAlign === 'split' || ps.heroAlign === 'split-dark'
                            ? `<div class="wb-thumb-aside" style="background:${ps.cardBg}; border:1px solid rgba(128,128,128,0.2);"></div>`
                            : ''}
                    </div>
                    <div class="wb-thumb-cards">
                        <span style="background:${ps.cardBg};"></span>
                        <span style="background:${ps.cardBg};"></span>
                        <span style="background:${ps.cardBg};"></span>
                    </div>
                </div>

                <div class="wb-preset-meta">
                    <div class="d-flex justify-content-between align-items-center gap-1">
                        <span class="fw-semibold text-white small">${escapeHtml(preset.name)}</span>
                        <span class="wb-mode-chip">${modeLabel}</span>
                    </div>
                    <div class="text-subtle-ink" style="font-size:0.72rem;">${escapeHtml(preset.category)}</div>
                    <div class="d-flex align-items-center justify-content-between mt-2">
                        <div class="d-flex gap-1">
                            ${preset.swatches.map((hex) => `<span class="wb-mini-swatch" style="background:${hex};"></span>`).join('')}
                        </div>
                        ${isSelected ? `<span class="wb-selected-tag"><i class="fa-solid fa-check me-1" aria-hidden="true"></i>Active</span>` : ''}
                    </div>
                </div>
            </button>
        `;
    }

    function renderEditorPanel() {
        const panelEl = bodyEl.querySelector('#wb-editor-panel');
        if (!panelEl) return;
        destroyPanelEditors();

        // Update sub-tab active states
        bodyEl.querySelectorAll('.wb-subtab').forEach((btn) => {
            const active = btn.dataset.wbTab === activePanel;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });

        const currentPreset = getWebsitePreset(draft.preset);
        const effectiveAccent = sanitizeHexColor(draft.accent_color, currentPreset.defaultAccent);

        // ====================================================================
        // SUB-TAB 1: THEMES & STYLE (Ultra-Detailed Studio)
        // ====================================================================
        if (activePanel === 'design') {
            const defaultSec = currentPreset.defaultSecondaryAccent || currentPreset.swatches[2] || effectiveAccent;
            const effectiveSecAccent = sanitizeHexColor(draft.secondary_accent_color, defaultSec);

            const categories = [
                { id: 'all', label: 'All Themes (10)' },
                { id: 'classic', label: 'Classic Academy' },
                { id: 'contemporary', label: 'Contemporary' },
                { id: 'stem', label: 'STEM & Tech' },
                { id: 'montessori', label: 'Early & Montessori' },
                { id: 'arts', label: 'Arts & Lyceum' },
                { id: 'minimalist', label: 'Minimalist' }
            ];

            const filteredPresets = activePresetCategory === 'all'
                ? WEBSITE_PRESETS
                : WEBSITE_PRESETS.filter((p) => {
                    const cat = (p.category + ' ' + p.name + ' ' + p.description).toLowerCase();
                    if (activePresetCategory === 'stem') return cat.includes('stem') || cat.includes('tech');
                    if (activePresetCategory === 'montessori') return cat.includes('montessori') || cat.includes('early');
                    if (activePresetCategory === 'arts') return cat.includes('arts') || cat.includes('lyceum') || cat.includes('conservatory');
                    if (activePresetCategory === 'minimalist') return cat.includes('minimal') || cat.includes('architecture');
                    if (activePresetCategory === 'classic') return cat.includes('classic') || cat.includes('heritage') || cat.includes('honors');
                    if (activePresetCategory === 'contemporary') return cat.includes('contemporary') || cat.includes('campus') || cat.includes('coastal') || cat.includes('collegiate');
                    return true;
                });

            panelEl.innerHTML = `
                <!-- 1. PRESET THEMES GALLERY -->
                <div class="mb-4">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <div>
                            <h3 class="h6 fw-semibold text-white mb-1">Theme Presets</h3>
                            <p class="small text-muted-ink mb-0">
                                Select a curated institutional design system. Customize typography, colors, cards, and geometry below.
                            </p>
                        </div>
                    </div>

                    <div class="wb-category-tabs">
                        ${categories.map((c) => `
                            <button type="button" class="wb-cat-btn ${activePresetCategory === c.id ? 'active' : ''}" data-cat="${c.id}">
                                ${escapeHtml(c.label)}
                            </button>
                        `).join('')}
                    </div>

                    <div class="wb-preset-grid mt-2">
                        ${filteredPresets.map((p) => renderMiniPresetCard(p)).join('')}
                    </div>

                    <div class="surface-inset p-3 mt-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <div class="small text-muted-ink">
                            <strong class="text-white">${escapeHtml(currentPreset.name)}:</strong> ${escapeHtml(currentPreset.description)}
                        </div>
                        <button type="button" id="wb-load-preset-copy" class="btn btn-ghost-minimal btn-sm text-nowrap">
                            <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i> Load Preset Sample Copy
                        </button>
                    </div>
                </div>

                <!-- 2. BRAND COLOR HARMONY & SURFACES -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-palette text-subtle-ink" aria-hidden="true"></i>
                        <span>Brand Color Palette &amp; Surfaces</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Tune your primary brand accent, secondary badge/highlight tone, and background brightness.
                    </div>

                    <!-- Primary Accent -->
                    <div class="mb-3">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <label class="lobey-label mb-0">Primary Brand Accent</label>
                            ${draft.accent_color ? `<button type="button" id="wb-reset-accent" class="btn btn-link btn-sm p-0 text-muted-ink text-decoration-none" style="font-size:0.72rem;">Reset to default (${escapeHtml(currentPreset.defaultAccent)})</button>` : `<span class="small text-subtle-ink" style="font-size:0.72rem;">Default: ${escapeHtml(currentPreset.defaultAccent)}</span>`}
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-2">
                            <input type="color" id="wb-accent-picker" value="${escapeHtml(effectiveAccent)}" class="form-control form-control-color lobey-input p-1" style="width:38px; height:34px;" title="Pick custom primary color" />
                            ${CURATED_ACCENT_SWATCHES.map((sw) => `
                                <button type="button" class="wb-accent-swatch ${effectiveAccent.toLowerCase() === sw.hex.toLowerCase() ? 'active' : ''}" data-accent-hex="${sw.hex}" style="background:${sw.hex};" title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"></button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Secondary Accent -->
                    <div class="mb-3">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <label class="lobey-label mb-0">Secondary Accent / Highlight Tone</label>
                            ${draft.secondary_accent_color ? `<button type="button" id="wb-reset-secondary-accent" class="btn btn-link btn-sm p-0 text-muted-ink text-decoration-none" style="font-size:0.72rem;">Reset to default (${escapeHtml(defaultSec)})</button>` : `<span class="small text-subtle-ink" style="font-size:0.72rem;">Default: ${escapeHtml(defaultSec)}</span>`}
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-2">
                            <input type="color" id="wb-sec-accent-picker" value="${escapeHtml(effectiveSecAccent)}" class="form-control form-control-color lobey-input p-1" style="width:38px; height:34px;" title="Pick custom secondary color" />
                            ${CURATED_SECONDARY_SWATCHES.map((sw) => `
                                <button type="button" class="wb-accent-swatch ${effectiveSecAccent.toLowerCase() === sw.hex.toLowerCase() ? 'active' : ''}" data-sec-hex="${sw.hex}" style="background:${sw.hex};" title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"></button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Contrast Mode & Surface Tone -->
                    <div class="row g-2 mb-1">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Theme Contrast Mode</label>
                            <div class="wb-seg-group">
                                ${COLOR_MODE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.color_mode === opt.id ? 'active' : ''}" data-color-mode="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Surface Canvas Tone</label>
                            <div class="wb-seg-group">
                                ${SURFACE_SHADE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.surface_shade === opt.id ? 'active' : ''}" data-surface-shade="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 3. TYPOGRAPHY & FONT PAIRINGS -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-font text-subtle-ink" aria-hidden="true"></i>
                        <span>Typography &amp; Heading Hierarchy</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Curated Google Font pairings, optical scaling, and headline font weights.
                    </div>

                    <div class="wb-font-grid mb-3">
                        ${FONT_PAIRING_OPTIONS.map((opt) => `
                            <button type="button" class="wb-font-card ${draft.font_pairing === opt.id ? 'active' : ''}" data-font-pairing="${opt.id}">
                                <div class="wb-font-card-sample ${opt.id === 'serif_sans' || opt.id === 'editorial_serif' ? 'font-serif' : (opt.id === 'mono_tech' ? 'font-mono' : '')}">${escapeHtml(opt.sample)}</div>
                                <div class="wb-font-card-name">${escapeHtml(opt.name)}</div>
                                <div class="wb-font-card-desc">${escapeHtml(opt.desc)}</div>
                            </button>
                        `).join('')}
                    </div>

                    <div class="row g-2 mb-1">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Typography Scale</label>
                            <div class="wb-seg-group">
                                <button type="button" class="wb-seg-btn ${draft.font_scale === 'compact' ? 'active' : ''}" data-font-scale="compact">Compact (92%)</button>
                                <button type="button" class="wb-seg-btn ${draft.font_scale === 'normal' ? 'active' : ''}" data-font-scale="normal">Standard (100%)</button>
                                <button type="button" class="wb-seg-btn ${draft.font_scale === 'generous' ? 'active' : ''}" data-font-scale="generous">Generous (108%)</button>
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Headline Font Weight</label>
                            <div class="wb-seg-group">
                                ${HEADING_WEIGHT_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.heading_weight === opt.id ? 'active' : ''}" data-heading-weight="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 4. CARD ARCHITECTURE & DEPTH (Ultra-Detailed) -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-layer-group text-subtle-ink" aria-hidden="true"></i>
                        <span>Card Architecture &amp; Component Depth</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Fine-tune card shadow elevation, border styles, hover motion, padding, and icon treatments.
                    </div>

                    <!-- Card Elevation -->
                    <div class="mb-3">
                        <label class="lobey-label">Card Elevation &amp; Depth</label>
                        <div class="wb-seg-group">
                            ${CARD_ELEVATION_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.card_elevation === opt.id ? 'active' : ''}" data-card-elevation="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Card Border Style -->
                    <div class="mb-3">
                        <label class="lobey-label">Card Border &amp; Accent Stripe Style</label>
                        <div class="wb-seg-group">
                            ${CARD_BORDER_STYLE_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.card_border_style === opt.id ? 'active' : ''}" data-card-border="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Card Hover Effect -->
                    <div class="mb-3">
                        <label class="lobey-label">Card Hover Motion Effect</label>
                        <div class="wb-seg-group">
                            ${CARD_HOVER_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.card_hover_effect === opt.id ? 'active' : ''}" data-card-hover="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Card Padding & Icon Container -->
                    <div class="row g-2 mb-1">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Card Internal Padding</label>
                            <div class="wb-seg-group">
                                ${CARD_PADDING_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.card_padding === opt.id ? 'active' : ''}" data-card-pad="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Card Icon Container Style</label>
                            <div class="wb-seg-group">
                                ${CARD_ICON_STYLE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.card_icon_style === opt.id ? 'active' : ''}" data-card-icon="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 5. SECTION & LAYOUT ARCHITECTURE -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-border-all text-subtle-ink" aria-hidden="true"></i>
                        <span>Section Rhythm &amp; Dividers</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Control vertical spacing rhythm between sections, separator dividers, and alternating surface tints.
                    </div>

                    <div class="mb-3">
                        <label class="lobey-label">Section Vertical Spacing Rhythm</label>
                        <div class="wb-seg-group">
                            ${SECTION_SPACING_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.section_spacing === opt.id ? 'active' : ''}" data-sec-spacing="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="row g-2 mb-1">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Section Divider Style</label>
                            <div class="wb-seg-group">
                                ${SECTION_DIVIDER_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.section_divider === opt.id ? 'active' : ''}" data-sec-divider="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Section Background Alternation</label>
                            <div class="wb-seg-group">
                                ${SECTION_BG_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.section_backgrounds === opt.id ? 'active' : ''}" data-sec-bg="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 6. BUTTONS & GEOMETRY -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-shapes text-subtle-ink" aria-hidden="true"></i>
                        <span>Buttons &amp; Component Geometry</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Corner radius rounding and button fill styling across the entire school site.
                    </div>

                    <!-- Corner Radius -->
                    <div class="mb-3">
                        <label class="lobey-label">Component Corner Radius</label>
                        <div class="wb-seg-group">
                            ${BORDER_RADIUS_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.border_radius === opt.id ? 'active' : ''}" data-border-radius="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="row g-2 mb-1">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Primary Button Fill Style</label>
                            <div class="wb-seg-group">
                                ${BUTTON_STYLE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.button_style === opt.id ? 'active' : ''}" data-btn-style="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Button Corner Shape</label>
                            <div class="wb-seg-group">
                                ${BUTTON_RADIUS_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.button_radius === opt.id ? 'active' : ''}" data-btn-radius="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 7. NAVIGATION & FOOTER PRESENTATION -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-window-maximize text-subtle-ink" aria-hidden="true"></i>
                        <span>Navigation &amp; Footer Presentation</span>
                    </div>
                    <div class="wb-section-card-subtitle">
                        Floating header bar treatment and footer layout architecture.
                    </div>

                    <div class="row g-2 mb-2">
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Navigation Bar Style</label>
                            <div class="wb-seg-group">
                                ${NAVBAR_STYLE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.navbar_style === opt.id ? 'active' : ''}" data-navbar-style="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="lobey-label">Footer Architecture</label>
                            <div class="wb-seg-group">
                                ${FOOTER_STYLE_OPTIONS.map((opt) => `
                                    <button type="button" class="wb-seg-btn ${draft.footer_style === opt.id ? 'active' : ''}" data-footer-style="${opt.id}">
                                        ${escapeHtml(opt.label)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>

                    <div class="pt-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <span class="small text-subtle-ink" style="font-size:0.72rem;">Hold-to-confirm protection active</span>
                        ${renderLongPressButton({
                            id: 'wb-reset-theme-customizations',
                            label: 'Hold to Reset Theme Defaults',
                            icon: 'rotate-left',
                            durationMs: 1200,
                            variant: 'warning',
                            title: 'Hold button for 1.2s to reset all theme customizations back to preset defaults'
                        })}
                    </div>
                </div>
            `;

            panelEl.querySelectorAll('.wb-cat-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activePresetCategory = btn.dataset.cat;
                    renderEditorPanel();
                });
            });

            panelEl.querySelectorAll('.wb-preset-card').forEach((card) => {
                card.addEventListener('click', () => {
                    const nextId = card.dataset.presetId;
                    if (draft.preset === nextId) return;
                    draft.preset = nextId;
                    const nextPreset = getWebsitePreset(nextId);
                    if (nextPreset?.defaultRadius) draft.border_radius = nextPreset.defaultRadius;
                    if (nextPreset?.defaultFontPairing) draft.font_pairing = nextPreset.defaultFontPairing;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelector('#wb-load-preset-copy')?.addEventListener('click', () => {
                const sample = currentPreset.sampleContent(tenant.school_name || 'Our School');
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
                refreshPreviewNow();
                toast.info('Sample copy loaded', `Loaded tailored content for ${currentPreset.name}.`);
            });

            panelEl.querySelector('#wb-accent-picker')?.addEventListener('input', (e) => {
                draft.accent_color = e.target.value;
                schedulePreviewRefresh();
            });

            panelEl.querySelectorAll('[data-accent-hex]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.accent_color = btn.dataset.accentHex;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelector('#wb-reset-accent')?.addEventListener('click', () => {
                draft.accent_color = '';
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelector('#wb-sec-accent-picker')?.addEventListener('input', (e) => {
                draft.secondary_accent_color = e.target.value;
                schedulePreviewRefresh();
            });

            panelEl.querySelectorAll('[data-sec-hex]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.secondary_accent_color = btn.dataset.secHex;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelector('#wb-reset-secondary-accent')?.addEventListener('click', () => {
                draft.secondary_accent_color = '';
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('[data-color-mode]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.color_mode = btn.dataset.colorMode;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-surface-shade]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.surface_shade = btn.dataset.surfaceShade;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-font-pairing]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.font_pairing = btn.dataset.fontPairing;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-font-scale]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.font_scale = btn.dataset.fontScale;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-heading-weight]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.heading_weight = btn.dataset.headingWeight;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-border-radius]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.border_radius = btn.dataset.borderRadius;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-card-elevation]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.card_elevation = btn.dataset.cardElevation;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-card-border]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.card_border_style = btn.dataset.cardBorder;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-card-hover]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.card_hover_effect = btn.dataset.cardHover;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-card-pad]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.card_padding = btn.dataset.cardPad;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-card-icon]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.card_icon_style = btn.dataset.cardIcon;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-sec-spacing]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.section_spacing = btn.dataset.secSpacing;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-sec-divider]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.section_divider = btn.dataset.secDivider;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-sec-bg]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.section_backgrounds = btn.dataset.secBg;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-btn-style]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.button_style = btn.dataset.btnStyle;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-btn-radius]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.button_radius = btn.dataset.btnRadius;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-navbar-style]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.navbar_style = btn.dataset.navbarStyle;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-footer-style]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.footer_style = btn.dataset.footerStyle;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            const resetBtn = panelEl.querySelector('#wb-reset-theme-customizations');
            if (resetBtn) {
                bindLongPressButton(resetBtn, () => {
                    draft.accent_color = '';
                    draft.secondary_accent_color = '';
                    draft.color_mode = 'auto';
                    draft.surface_shade = 'default';
                    draft.font_pairing = currentPreset.defaultFontPairing || 'system';
                    draft.font_scale = 'normal';
                    draft.heading_weight = 'bold';
                    draft.border_radius = currentPreset.defaultRadius || 'classic';
                    draft.card_elevation = 'subtle';
                    draft.card_border_style = 'default';
                    draft.card_hover_effect = 'lift';
                    draft.card_padding = 'comfortable';
                    draft.card_icon_style = 'soft_circle';
                    draft.section_spacing = 'normal';
                    draft.section_divider = 'clean';
                    draft.section_backgrounds = 'uniform';
                    draft.button_style = 'solid';
                    draft.button_radius = 'theme';
                    draft.navbar_style = 'sticky_glass';
                    draft.footer_style = 'institutional_4col';
                    renderEditorPanel();
                    refreshPreviewNow();
                    toast.info('Theme Customizations Reset', 'All styling properties returned to baseline preset values.');
                });
            }

            return;
        }

        // ====================================================================
        // SUB-TAB 2: HERO & STORY
        // ====================================================================
        if (activePanel === 'hero') {
            panelEl.innerHTML = `
                <!-- 1. HERO ARCHITECTURE & PATTERN -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-compass-drafting text-subtle-ink" aria-hidden="true"></i>
                        <span>Hero Layout Architecture &amp; Textures</span>
                    </div>

                    <div class="mb-3">
                        <label class="lobey-label">Hero Architecture Layout</label>
                        <div class="wb-seg-group">
                            ${HERO_LAYOUT_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.hero_layout === opt.id ? 'active' : ''}" data-hero-layout="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="mb-2">
                        <label class="lobey-label">Hero Background Texture</label>
                        <div class="wb-seg-group">
                            ${HERO_PATTERN_OPTIONS.map((opt) => `
                                <button type="button" class="wb-seg-btn ${draft.hero_pattern === opt.id ? 'active' : ''}" data-hero-pattern="${opt.id}">
                                    ${escapeHtml(opt.label)}
                                </button>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <!-- 2. HERO CAMPUS COVER PHOTO -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-camera text-subtle-ink" aria-hidden="true"></i>
                        <span>Campus Cover Photo</span>
                    </div>
                    <div class="lobey-dropzone" id="wb-hero-dropzone" tabindex="0" role="button" aria-label="Upload or drag hero campus cover photo">
                        <input type="file" id="wb-hero-img-input" accept="image/png,image/jpeg,image/webp" class="d-none" />
                        <div class="lobey-dropzone-thumb">
                            ${draft.hero_image_data_url
                                ? `<img src="${escapeHtml(draft.hero_image_data_url)}" alt="Hero cover" style="object-fit:cover;" />`
                                : `<i class="fa-solid fa-image" aria-hidden="true"></i>`}
                        </div>
                        <div class="flex-grow-1 min-w-0">
                            <div class="small fw-medium text-white">${draft.hero_image_data_url ? 'Hero cover photo active' : 'Drop campus photo here or click to browse'}</div>
                            <div class="text-subtle-ink" style="font-size:0.72rem;">Drag &amp; drop PNG, JPG, or WebP. Automatically optimized.</div>
                        </div>
                        ${draft.hero_image_data_url ? `
                            <button type="button" id="wb-clear-hero-img" data-dropzone-clear class="btn btn-ghost-minimal btn-sm py-1 px-2" title="Remove hero photo">
                                <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                            </button>
                        ` : ''}
                    </div>
                </div>

                <!-- 3. HERO COPY & CALL-TO-ACTIONS -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-pen-fancy text-subtle-ink" aria-hidden="true"></i>
                        <span>Hero Headlines &amp; Portal CTAs</span>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Small Eyebrow Label</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="hero_eyebrow" value="${escapeHtml(draft.hero_eyebrow)}" placeholder="e.g. Est. Academic Tradition \u00b7 Excellence & Character" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Homepage Headline <span class="text-danger">*</span></label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="hero_title" value="${escapeHtml(draft.hero_title)}" placeholder="e.g. Welcome to St. Jude's Academy" required />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Hero Mission Statement / Subtitle</label>
                        <div id="wb-rte-hero-subtitle"></div>
                    </div>
                    <div class="row g-2">
                        <div class="col-sm-6">
                            <label class="lobey-label">Primary CTA Button Label</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="primary_cta_label" value="${escapeHtml(draft.primary_cta_label)}" placeholder="School Portal Sign In" />
                        </div>
                        <div class="col-sm-6">
                            <label class="lobey-label">Secondary CTA Button Label</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="secondary_cta_label" value="${escapeHtml(draft.secondary_cta_label)}" placeholder="Explore Academics" />
                        </div>
                    </div>
                </div>

                <!-- 4. ABOUT OUR SCHOOL STORY -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-book text-subtle-ink" aria-hidden="true"></i>
                        <span>About Our School Story</span>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">About Heading</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="about_heading" value="${escapeHtml(draft.about_heading)}" placeholder="Rooted in tradition, prepared for tomorrow." />
                    </div>
                    <div>
                        <label class="lobey-label">About School Story &amp; Values</label>
                        <div id="wb-rte-about-text"></div>
                    </div>
                </div>

                <!-- 5. PRINCIPAL'S WELCOME -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-quote-left text-subtle-ink" aria-hidden="true"></i>
                        <span>Principal / Head of School Welcome</span>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Leadership Welcome Quote</label>
                        <div id="wb-rte-principal-quote"></div>
                    </div>
                    <div class="row g-2">
                        <div class="col-sm-6">
                            <label class="lobey-label">Leader Name</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="principal_name" value="${escapeHtml(draft.principal_name)}" placeholder="Dr. Grace Danjuma" />
                        </div>
                        <div class="col-sm-6">
                            <label class="lobey-label">Title / Role</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="principal_title" value="${escapeHtml(draft.principal_title)}" placeholder="Head of School" />
                        </div>
                    </div>
                </div>
            `;

            panelEl.querySelectorAll('[data-hero-layout]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.hero_layout = btn.dataset.heroLayout;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            panelEl.querySelectorAll('[data-hero-pattern]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.hero_pattern = btn.dataset.heroPattern;
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            const heroDropzone = panelEl.querySelector('#wb-hero-dropzone');
            const heroInput = panelEl.querySelector('#wb-hero-img-input');
            const heroClearBtn = panelEl.querySelector('#wb-clear-hero-img');

            if (heroDropzone && heroInput) {
                bindFileDropzone(heroDropzone, {
                    inputEl: heroInput,
                    acceptMime: ['image/png', 'image/jpeg', 'image/webp'],
                    maxBytes: 900000,
                    onFileAccepted: (file, dataUrl) => {
                        draft.hero_image_data_url = dataUrl;
                        renderEditorPanel();
                        refreshPreviewNow();
                    },
                    onError: (msg) => toast.warning('Photo error', msg)
                });
            }

            heroClearBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                draft.hero_image_data_url = '';
                renderEditorPanel();
                refreshPreviewNow();
            });

            bindDirectFields(panelEl);
            activePanelEditors.push(
                mountRichTextEditor(panelEl.querySelector('#wb-rte-hero-subtitle'), {
                    value: draft.hero_subtitle,
                    preset: 'compact',
                    minHeight: '72px',
                    placeholder: 'Share your school mission statement or tagline...',
                    ariaLabel: 'Hero subtitle',
                    onChange: (html) => { draft.hero_subtitle = html; schedulePreviewRefresh(); }
                }),
                mountRichTextEditor(panelEl.querySelector('#wb-rte-about-text'), {
                    value: draft.about_text,
                    preset: 'full',
                    minHeight: '148px',
                    placeholder: 'Tell families about your school history, values, and academic culture...',
                    ariaLabel: 'About our school',
                    onChange: (html) => { draft.about_text = html; schedulePreviewRefresh(); }
                }),
                mountRichTextEditor(panelEl.querySelector('#wb-rte-principal-quote'), {
                    value: draft.principal_quote,
                    preset: 'full',
                    minHeight: '112px',
                    placeholder: 'Share a brief welcome message from school leadership...',
                    ariaLabel: 'Principal welcome quote',
                    onChange: (html) => { draft.principal_quote = html; schedulePreviewRefresh(); }
                })
            );
            return;
        }

        // ====================================================================
        // SUB-TAB 3: CARDS & ELEMENTS STUDIO (Drag & Drop Elements Deck)
        // ====================================================================
        if (activePanel === 'cards') {
            panelEl.innerHTML = `
                <!-- 1. METRIC / STAT CARDS -->
                <div class="wb-section-card">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div class="wb-section-card-title mb-0">
                            <i class="fa-solid fa-chart-simple text-subtle-ink" aria-hidden="true"></i>
                            <span>Highlight Metric Cards</span>
                        </div>
                        <button type="button" id="wb-add-stat" class="btn btn-ghost-minimal btn-sm" ${draft.stats.length >= 6 ? 'disabled' : ''}>
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> Add Metric
                        </button>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag cards to reorder your stats highlight bar. Shown right below the hero (up to 6).
                    </div>

                    <div class="lobey-sortable-list" id="wb-stats-sortable">
                        ${draft.stats.map((st, idx, arr) => `
                            <div class="lobey-sort-item" data-sort-item data-sort-index="${idx}">
                                <div class="d-flex align-items-center gap-2">
                                    <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder metric card" aria-label="Drag metric card ${idx + 1}">
                                        <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                    </button>
                                    <div class="row g-2 flex-grow-1 align-items-center">
                                        <div class="col-4">
                                            <input type="text" class="form-control form-control-sm lobey-input wb-stat-input" data-idx="${idx}" data-prop="value" value="${escapeHtml(st.value)}" placeholder="e.g. 99%" />
                                        </div>
                                        <div class="col-8">
                                            <input type="text" class="form-control form-control-sm lobey-input wb-stat-input" data-idx="${idx}" data-prop="label" value="${escapeHtml(st.label)}" placeholder="e.g. University Placement Rate" />
                                        </div>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <button type="button" class="lobey-icon-btn wb-repeater-menu-btn" data-wb-type="stats" data-idx="${idx}" data-tooltip="Metric options" aria-label="Metric options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        `).join('') || `<div class="small text-subtle-ink py-2">No metric cards. Click "Add Metric" to add one.</div>`}
                    </div>
                </div>

                <!-- 2. CAMPUS PILLARS & FEATURES CARDS -->
                <div class="wb-section-card">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div class="wb-section-card-title mb-0">
                            <i class="fa-solid fa-star text-subtle-ink" aria-hidden="true"></i>
                            <span>Campus Pillars &amp; Distinction Cards</span>
                        </div>
                        <button type="button" id="wb-add-feature" class="btn btn-ghost-minimal btn-sm" ${draft.features.length >= 8 ? 'disabled' : ''}>
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> Add Pillar Card
                        </button>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag cards to reorder your campus strengths, facilities, and unique institutional pillars (up to 8).
                    </div>

                    <div class="lobey-sortable-list" id="wb-features-sortable">
                        ${draft.features.map((ft, idx, arr) => `
                            <div class="wb-repeater-item lobey-sort-item" data-sort-item data-sort-index="${idx}">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder card" aria-label="Drag pillar card ${idx + 1}">
                                            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                        </button>
                                        <span class="small fw-medium text-white">Pillar Card #${idx + 1}</span>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <button type="button" class="lobey-icon-btn wb-repeater-menu-btn" data-wb-type="features" data-idx="${idx}" data-tooltip="Pillar options" aria-label="Pillar options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="row g-2 mb-2">
                                    <div class="col-sm-5">
                                        <label class="lobey-label" style="font-size:0.68rem;">Card Icon</label>
                                        <div class="d-flex align-items-center gap-2">
                                            <span class="ss-feature-icon" style="width:34px; height:34px; font-size:0.95rem; flex-shrink:0;">
                                                <i class="${escapeHtml(ft.icon || 'fa-solid fa-star')}" aria-hidden="true"></i>
                                            </span>
                                            <select class="form-select form-select-sm lobey-input wb-feature-input" data-idx="${idx}" data-prop="icon">
                                                ${PROGRAM_ICON_OPTIONS.map((opt) => `
                                                    <option value="${opt.value}" ${ft.icon === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
                                                `).join('')}
                                            </select>
                                        </div>
                                    </div>
                                    <div class="col-sm-3">
                                        <label class="lobey-label" style="font-size:0.68rem;">Badge / Tag</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-feature-input" data-idx="${idx}" data-prop="badge" value="${escapeHtml(ft.badge)}" placeholder="e.g. STEM" />
                                    </div>
                                    <div class="col-sm-4">
                                        <label class="lobey-label" style="font-size:0.68rem;">Pillar Title</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-feature-input" data-idx="${idx}" data-prop="title" value="${escapeHtml(ft.title)}" placeholder="e.g. Olympic Athletics Pavilion" />
                                    </div>
                                </div>
                                <div>
                                    <label class="lobey-label" style="font-size:0.68rem;">Pillar Description</label>
                                    <textarea class="form-control form-control-sm lobey-input wb-feature-input" rows="2" data-idx="${idx}" data-prop="description" placeholder="Short description of this facility or academic strength...">${escapeHtml(ft.description)}</textarea>
                                </div>
                            </div>
                        `).join('') || `<div class="small text-subtle-ink py-2">No pillar cards yet. Click "Add Pillar Card" to highlight your facilities or values.</div>`}
                    </div>
                </div>

                <!-- 3. ACADEMIC PROGRAM CARDS -->
                <div class="wb-section-card">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div class="wb-section-card-title mb-0">
                            <i class="fa-solid fa-graduation-cap text-subtle-ink" aria-hidden="true"></i>
                            <span>Academic Program Cards</span>
                        </div>
                        <button type="button" id="wb-add-program" class="btn btn-ghost-minimal btn-sm" ${draft.programs.length >= 8 ? 'disabled' : ''}>
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> Add Program Card
                        </button>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag cards to reorder your educational programs, curricula, and departments (up to 8).
                    </div>

                    <div class="surface-inset p-3 mb-3">
                        <div class="form-check form-switch mb-0">
                            <input class="form-check-input" type="checkbox" id="wbShowStagesSwitch" ${draft.sections.show_curriculum_stages ? 'checked' : ''} />
                            <label class="form-check-label small text-white ms-2" for="wbShowStagesSwitch">
                                Also include automatic Curriculum Stages breakdown panel inside Programs
                            </label>
                        </div>
                    </div>

                    <div class="lobey-sortable-list" id="wb-programs-sortable">
                        ${draft.programs.map((prog, idx, arr) => `
                            <div class="wb-repeater-item lobey-sort-item" data-sort-item data-sort-index="${idx}">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder program" aria-label="Drag program ${idx + 1}">
                                            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                        </button>
                                        <span class="small fw-medium text-white">Program Card #${idx + 1}</span>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <button type="button" class="lobey-icon-btn wb-repeater-menu-btn" data-wb-type="programs" data-idx="${idx}" data-tooltip="Program options" aria-label="Program options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="row g-2 mb-2">
                                    <div class="col-sm-5">
                                        <label class="lobey-label" style="font-size:0.68rem;">Program Icon</label>
                                        <div class="d-flex align-items-center gap-2">
                                            <span class="ss-program-icon" style="width:34px; height:34px; font-size:0.95rem; margin-bottom:0; flex-shrink:0;">
                                                <i class="${escapeHtml(prog.icon || 'fa-solid fa-book-open')}" aria-hidden="true"></i>
                                            </span>
                                            <select class="form-select form-select-sm lobey-input wb-program-input" data-idx="${idx}" data-prop="icon">
                                                ${PROGRAM_ICON_OPTIONS.map((opt) => `
                                                    <option value="${opt.value}" ${prog.icon === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
                                                `).join('')}
                                            </select>
                                        </div>
                                    </div>
                                    <div class="col-sm-7">
                                        <label class="lobey-label" style="font-size:0.68rem;">Program Title</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-program-input" data-idx="${idx}" data-prop="title" value="${escapeHtml(prog.title)}" placeholder="Program title" />
                                    </div>
                                </div>
                                <div>
                                    <label class="lobey-label" style="font-size:0.68rem;">Description</label>
                                    <textarea class="form-control form-control-sm lobey-input wb-program-input" rows="2" data-idx="${idx}" data-prop="description" placeholder="Describe the academic curriculum or division...">${escapeHtml(prog.description)}</textarea>
                                </div>
                            </div>
                        `).join('') || `<div class="small text-subtle-ink py-2">No programs yet. Click "Add Program Card" to showcase your subjects or divisions.</div>`}
                    </div>
                </div>

                <!-- 4. TESTIMONIAL & COMMUNITY QUOTE CARDS -->
                <div class="wb-section-card">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div class="wb-section-card-title mb-0">
                            <i class="fa-solid fa-comments text-subtle-ink" aria-hidden="true"></i>
                            <span>Testimonials &amp; Community Voices</span>
                        </div>
                        <button type="button" id="wb-add-testimonial" class="btn btn-ghost-minimal btn-sm" ${draft.testimonials.length >= 6 ? 'disabled' : ''}>
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> Add Testimonial Card
                        </button>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag cards to reorder quotes from parents, alumni, and scholars (up to 6).
                    </div>

                    <div class="lobey-sortable-list" id="wb-testimonials-sortable">
                        ${draft.testimonials.map((t, idx, arr) => `
                            <div class="wb-repeater-item lobey-sort-item" data-sort-item data-sort-index="${idx}">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder testimonial" aria-label="Drag quote ${idx + 1}">
                                            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                        </button>
                                        <span class="small fw-medium text-white">Quote Card #${idx + 1}</span>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <button type="button" class="lobey-icon-btn wb-repeater-menu-btn" data-wb-type="testimonials" data-idx="${idx}" data-tooltip="Testimonial options" aria-label="Testimonial options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="mb-2">
                                    <label class="lobey-label" style="font-size:0.68rem;">Quote Text</label>
                                    <textarea class="form-control form-control-sm lobey-input wb-testimonial-input" rows="2" data-idx="${idx}" data-prop="quote" placeholder="What does this community member say about your school?">${escapeHtml(t.quote)}</textarea>
                                </div>
                                <div class="row g-2">
                                    <div class="col-sm-5">
                                        <label class="lobey-label" style="font-size:0.68rem;">Author Name</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-testimonial-input" data-idx="${idx}" data-prop="author" value="${escapeHtml(t.author)}" placeholder="Dr. Sarah Al-Mansour" />
                                    </div>
                                    <div class="col-sm-4">
                                        <label class="lobey-label" style="font-size:0.68rem;">Affiliation / Role</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-testimonial-input" data-idx="${idx}" data-prop="role" value="${escapeHtml(t.role)}" placeholder="Parent of Class of '25" />
                                    </div>
                                    <div class="col-sm-3">
                                        <label class="lobey-label" style="font-size:0.68rem;">Star Rating</label>
                                        <select class="form-select form-select-sm lobey-input wb-testimonial-input" data-idx="${idx}" data-prop="rating">
                                            <option value="5" ${t.rating === 5 ? 'selected' : ''}>5 Stars \u2605\u2605\u2605\u2605\u2605</option>
                                            <option value="4" ${t.rating === 4 ? 'selected' : ''}>4 Stars \u2605\u2605\u2605\u2605\u2606</option>
                                            <option value="3" ${t.rating === 3 ? 'selected' : ''}>3 Stars \u2605\u2605\u2605\u2606\u2606</option>
                                        </select>
                                    </div>
                                </div>
                            </div>
                        `).join('') || `<div class="small text-subtle-ink py-2">No testimonials yet. Click "Add Testimonial Card" to share quotes from parents and students.</div>`}
                    </div>
                </div>
            `;

            // Stat Cards bindings
            panelEl.querySelector('#wb-add-stat')?.addEventListener('click', () => {
                if (draft.stats.length >= 6) return;
                draft.stats.push({ value: '100%', label: 'Key Achievement' });
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('.wb-stat-input').forEach((inp) => {
                inp.addEventListener('input', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.stats[idx]) {
                        draft.stats[idx][inp.dataset.prop] = inp.value;
                        schedulePreviewRefresh();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-remove-stat').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.stats.splice(Number(btn.dataset.idx), 1);
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            bindSortableList(panelEl.querySelector('#wb-stats-sortable'), {
                onReorder: (from, to) => {
                    arrayMove(draft.stats, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('.wb-repeater-menu-btn').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    const type = btn.dataset.wbType;
                    const idx = Number(btn.dataset.idx);
                    let targetArray = null;
                    let itemName = 'Card';
                    if (type === 'stats') { targetArray = draft.stats; itemName = 'Metric'; }
                    else if (type === 'features') { targetArray = draft.features; itemName = 'Pillar Card'; }
                    else if (type === 'programs') { targetArray = draft.programs; itemName = 'Program'; }
                    else if (type === 'testimonials') { targetArray = draft.testimonials; itemName = 'Quote'; }
                    else if (type === 'announcements') { targetArray = draft.announcements; itemName = 'Notice'; }
                    if (!targetArray || isNaN(idx)) return;

                    openMenu({
                        trigger: e.currentTarget,
                        width: 190,
                        items: [
                            {
                                label: 'Move Up',
                                icon: 'arrow-up',
                                disabled: idx === 0,
                                onSelect: () => {
                                    arrayMove(targetArray, idx, idx - 1);
                                    renderEditorPanel();
                                    refreshPreviewNow();
                                }
                            },
                            {
                                label: 'Move Down',
                                icon: 'arrow-down',
                                disabled: idx === targetArray.length - 1,
                                onSelect: () => {
                                    arrayMove(targetArray, idx, idx + 1);
                                    renderEditorPanel();
                                    refreshPreviewNow();
                                }
                            },
                            { type: 'divider' },
                            {
                                label: `Remove ${itemName}`,
                                icon: 'trash-can',
                                danger: true,
                                onSelect: () => {
                                    targetArray.splice(idx, 1);
                                    renderEditorPanel();
                                    refreshPreviewNow();
                                }
                            }
                        ]
                    });
                });
            });

            // Feature Cards bindings
            panelEl.querySelector('#wb-add-feature')?.addEventListener('click', () => {
                if (draft.features.length >= 8) return;
                draft.features.push({
                    icon: 'fa-solid fa-star',
                    badge: 'Distinction',
                    title: 'New Campus Strength',
                    description: 'Highlight what makes this department, facility, or program exceptional.'
                });
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('.wb-feature-input').forEach((inp) => {
                inp.addEventListener('input', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.features[idx]) {
                        draft.features[idx][inp.dataset.prop] = inp.value;
                        schedulePreviewRefresh();
                    }
                });
                inp.addEventListener('change', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.features[idx]) {
                        draft.features[idx][inp.dataset.prop] = inp.value;
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-remove-feature').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.features.splice(Number(btn.dataset.idx), 1);
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            bindSortableList(panelEl.querySelector('#wb-features-sortable'), {
                onReorder: (from, to) => {
                    arrayMove(draft.features, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('#wb-features-sortable [data-move-up]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx > 0) {
                        arrayMove(draft.features, idx, idx - 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('#wb-features-sortable [data-move-down]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx < draft.features.length - 1) {
                        arrayMove(draft.features, idx, idx + 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            // Program Cards bindings
            panelEl.querySelector('#wb-add-program')?.addEventListener('click', () => {
                if (draft.programs.length >= 8) return;
                draft.programs.push({
                    icon: 'fa-solid fa-book-open',
                    title: 'New Academic Department',
                    description: 'Share details about this course of study, faculty approach, or certification.'
                });
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('.wb-program-input').forEach((inp) => {
                inp.addEventListener('input', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.programs[idx]) {
                        draft.programs[idx][inp.dataset.prop] = inp.value;
                        schedulePreviewRefresh();
                    }
                });
                inp.addEventListener('change', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.programs[idx]) {
                        draft.programs[idx][inp.dataset.prop] = inp.value;
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-remove-program').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.programs.splice(Number(btn.dataset.idx), 1);
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            bindSortableList(panelEl.querySelector('#wb-programs-sortable'), {
                onReorder: (from, to) => {
                    arrayMove(draft.programs, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('#wb-programs-sortable [data-move-up]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx > 0) {
                        arrayMove(draft.programs, idx, idx - 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('#wb-programs-sortable [data-move-down]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx < draft.programs.length - 1) {
                        arrayMove(draft.programs, idx, idx + 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelector('#wbShowStagesSwitch')?.addEventListener('change', (e) => {
                draft.sections.show_curriculum_stages = e.target.checked;
                refreshPreviewNow();
            });

            // Testimonial Cards bindings
            panelEl.querySelector('#wb-add-testimonial')?.addEventListener('click', () => {
                if (draft.testimonials.length >= 6) return;
                draft.testimonials.push({
                    quote: 'Share a testimonial from a satisfied parent, student, or alumnus.',
                    author: 'Parent / Scholar Name',
                    role: 'Class of 2026',
                    rating: 5
                });
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('.wb-testimonial-input').forEach((inp) => {
                inp.addEventListener('input', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.testimonials[idx]) {
                        draft.testimonials[idx][inp.dataset.prop] = inp.dataset.prop === 'rating' ? parseInt(inp.value, 10) : inp.value;
                        schedulePreviewRefresh();
                    }
                });
                inp.addEventListener('change', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.testimonials[idx]) {
                        draft.testimonials[idx][inp.dataset.prop] = inp.dataset.prop === 'rating' ? parseInt(inp.value, 10) : inp.value;
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-remove-testimonial').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.testimonials.splice(Number(btn.dataset.idx), 1);
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            bindSortableList(panelEl.querySelector('#wb-testimonials-sortable'), {
                onReorder: (from, to) => {
                    arrayMove(draft.testimonials, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('#wb-testimonials-sortable [data-move-up]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx > 0) {
                        arrayMove(draft.testimonials, idx, idx - 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('#wb-testimonials-sortable [data-move-down]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx < draft.testimonials.length - 1) {
                        arrayMove(draft.testimonials, idx, idx + 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            return;
        }

        // ====================================================================
        // SUB-TAB 4: PAGE LAYOUT (Drag & Drop Section Ordering)
        // ====================================================================
        if (activePanel === 'layout') {
            panelEl.innerHTML = `
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-bars-staggered text-subtle-ink" aria-hidden="true"></i>
                        <span>Homepage Sections Order &amp; Visibility</span>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag sections to rearrange your school homepage layout. Turn any section on or off.
                    </div>

                    <label class="wb-toggle-row mb-2">
                        <span class="small text-white"><i class="fa-solid fa-bullhorn text-subtle-ink me-2" aria-hidden="true"></i>Top Admissions Announcement Banner</span>
                        <span class="form-check form-switch mb-0">
                            <input class="form-check-input wb-section-toggle" type="checkbox" data-section-key="show_admissions" ${draft.sections.show_admissions ? 'checked' : ''} />
                        </span>
                    </label>

                    <div class="lobey-sortable-list" id="wb-sortable-sections">
                        ${(draft.section_order || DEFAULT_WEBSITE_SECTION_ORDER).map((secId, idx, arr) => {
                            const meta = WEBSITE_SECTION_META[secId];
                            if (!meta) return '';
                            const isEnabled = Boolean(draft.sections[meta.key]);
                            return `
                                <div class="lobey-sort-item ${!isEnabled ? 'is-disabled-block' : ''}" data-sort-item data-sec-id="${escapeHtml(secId)}" data-sort-index="${idx}">
                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder section" aria-label="Drag ${escapeHtml(meta.label)}">
                                            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                        </button>
                                        <span class="small fw-medium text-white flex-grow-1 text-truncate">${escapeHtml(meta.label)}</span>
                                        <button type="button" class="lobey-move-btn" data-move-up ${idx === 0 ? 'disabled' : ''} title="Move up" aria-label="Move up"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
                                        <button type="button" class="lobey-move-btn" data-move-down ${idx === arr.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move down"><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
                                        <span class="form-check form-switch mb-0 ms-1">
                                            <input class="form-check-input wb-section-toggle" type="checkbox" data-section-key="${meta.key}" ${isEnabled ? 'checked' : ''} />
                                        </span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>

                    <div class="surface-inset p-3 mt-3">
                        <label class="wb-toggle-row mb-0">
                            <span class="small text-muted-ink">Include Principal's Welcome Card inside About section</span>
                            <span class="form-check form-switch mb-0">
                                <input class="form-check-input wb-section-toggle" type="checkbox" data-section-key="show_principal" ${draft.sections.show_principal ? 'checked' : ''} />
                            </span>
                        </label>
                    </div>
                </div>
            `;

            panelEl.querySelectorAll('.wb-section-toggle').forEach((chk) => {
                chk.addEventListener('change', () => {
                    const key = chk.dataset.sectionKey;
                    if (key) {
                        draft.sections[key] = chk.checked;
                        const sortItem = chk.closest('.lobey-sort-item');
                        if (sortItem) {
                            sortItem.classList.toggle('is-disabled-block', !chk.checked);
                        }
                        refreshPreviewNow();
                        updateDirtyIndicator();
                    }
                });
            });

            bindSortableList(panelEl.querySelector('#wb-sortable-sections'), {
                onReorder: (from, to) => {
                    arrayMove(draft.section_order, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('#wb-sortable-sections [data-move-up]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx > 0) {
                        arrayMove(draft.section_order, idx, idx - 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('#wb-sortable-sections [data-move-down]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx < draft.section_order.length - 1) {
                        arrayMove(draft.section_order, idx, idx + 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            return;
        }

        // ====================================================================
        // SUB-TAB 5: NEWS & CONTACT
        // ====================================================================
        if (activePanel === 'contact') {
            panelEl.innerHTML = `
                <!-- 1. CAMPUS BULLETINS & ANNOUNCEMENTS -->
                <div class="wb-section-card">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div class="wb-section-card-title mb-0">
                            <i class="fa-solid fa-bullhorn text-subtle-ink" aria-hidden="true"></i>
                            <span>Campus News &amp; Bulletins</span>
                        </div>
                        <button type="button" id="wb-add-news" class="btn btn-ghost-minimal btn-sm" ${draft.announcements.length >= 6 ? 'disabled' : ''}>
                            <i class="fa-solid fa-plus me-1" aria-hidden="true"></i> Add Notice
                        </button>
                    </div>
                    <div class="wb-section-card-subtitle mb-3">
                        Drag to reorder notices and updates shown on your bulletin board (up to 6).
                    </div>

                    <div class="lobey-sortable-list" id="wb-news-list">
                        ${draft.announcements.map((item, idx, arr) => `
                            <div class="wb-repeater-item lobey-sort-item" data-sort-item data-sort-index="${idx}">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <div class="d-flex align-items-center gap-2">
                                        <button type="button" class="lobey-drag-handle" data-drag-handle title="Drag to reorder notice" aria-label="Drag notice ${idx + 1}">
                                            <i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>
                                        </button>
                                        <span class="small fw-medium text-white">Notice #${idx + 1}</span>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <button type="button" class="lobey-icon-btn wb-repeater-menu-btn" data-wb-type="announcements" data-idx="${idx}" data-tooltip="Notice options" aria-label="Notice options" aria-haspopup="menu" aria-expanded="false">
                                            <i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="row g-2 mb-2">
                                    <div class="col-sm-4">
                                        <label class="lobey-label" style="font-size:0.68rem;">Tag / Category</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-news-input" data-idx="${idx}" data-prop="tag" value="${escapeHtml(item.tag)}" placeholder="e.g. Admissions" />
                                    </div>
                                    <div class="col-sm-8">
                                        <label class="lobey-label" style="font-size:0.68rem;">Headline</label>
                                        <input type="text" class="form-control form-control-sm lobey-input wb-news-input" data-idx="${idx}" data-prop="title" value="${escapeHtml(item.title)}" placeholder="Announcement headline" />
                                    </div>
                                </div>
                                <div class="wb-news-rte-host" data-idx="${idx}"></div>
                            </div>
                        `).join('') || `<div class="small text-subtle-ink py-2">No announcements yet. Click "Add Notice" to post an update.</div>`}
                    </div>
                </div>

                <!-- 2. ADMISSIONS NOTICE & CTA -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-clipboard-check text-subtle-ink" aria-hidden="true"></i>
                        <span>Admissions Status &amp; Top Banner</span>
                    </div>
                    <div class="form-check form-switch mb-3">
                        <input class="form-check-input" type="checkbox" id="wbAdmissionsOpenCheck" ${draft.admissions_open ? 'checked' : ''} />
                        <label class="form-check-label small text-white ms-2" for="wbAdmissionsOpenCheck">
                            Admissions currently actively open for enrolment
                        </label>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Admissions Headline</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="admissions_title" value="${escapeHtml(draft.admissions_title)}" placeholder="e.g. Admissions Open for 2026/2027 Academic Session" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Banner Notice / Details</label>
                        <div id="wb-rte-admissions-note"></div>
                    </div>
                    <div>
                        <label class="lobey-label">Admissions Action Button Label</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="admissions_cta" value="${escapeHtml(draft.admissions_cta)}" placeholder="e.g. Apply for Enrolment" />
                    </div>
                </div>

                <!-- 3. CAMPUS ENQUIRIES & CONTACT -->
                <div class="wb-section-card">
                    <div class="wb-section-card-title">
                        <i class="fa-solid fa-location-dot text-subtle-ink" aria-hidden="true"></i>
                        <span>Campus Enquiries &amp; Visiting Hours</span>
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Contact Section Heading</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="contact_heading" value="${escapeHtml(draft.contact_heading)}" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Office &amp; Visiting Hours</label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="contact_hours" value="${escapeHtml(draft.contact_hours)}" placeholder="Monday - Friday, 7:30 AM - 4:00 PM" />
                    </div>
                    <div class="mb-3">
                        <label class="lobey-label">Campus Address Override <span class="text-subtle-ink">(leave blank to use Document Branding)</span></label>
                        <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="contact_address" value="${escapeHtml(draft.contact_address)}" placeholder="${escapeHtml(brand.address || '12 Rayfield Road, Jos')}" />
                    </div>
                    <div class="row g-2 mb-3">
                        <div class="col-sm-6">
                            <label class="lobey-label">Phone Override</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="contact_phone" value="${escapeHtml(draft.contact_phone)}" placeholder="${escapeHtml(brand.phone || '+234 800 000 0000')}" />
                        </div>
                        <div class="col-sm-6">
                            <label class="lobey-label">Email Override</label>
                            <input type="text" class="form-control form-control-sm lobey-input" data-wb-field="contact_email" value="${escapeHtml(draft.contact_email)}" placeholder="${escapeHtml(brand.email || 'admissions@school.edu')}" />
                        </div>
                    </div>
                    <div>
                        <label class="lobey-label">Custom Footer Note</label>
                        <div id="wb-rte-footer-note"></div>
                    </div>
                </div>
            `;

            panelEl.querySelector('#wbAdmissionsOpenCheck')?.addEventListener('change', (e) => {
                draft.admissions_open = e.target.checked;
                refreshPreviewNow();
            });

            panelEl.querySelector('#wb-add-news')?.addEventListener('click', () => {
                if (draft.announcements.length >= 6) return;
                draft.announcements.push({
                    tag: 'Update',
                    title: 'New Campus Announcement',
                    summary: 'Share important term dates, events, or admission reminders with families.'
                });
                renderEditorPanel();
                refreshPreviewNow();
            });

            panelEl.querySelectorAll('.wb-news-input').forEach((inp) => {
                inp.addEventListener('input', () => {
                    const idx = Number(inp.dataset.idx);
                    if (draft.announcements[idx]) {
                        draft.announcements[idx][inp.dataset.prop] = inp.value;
                        schedulePreviewRefresh();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-news-rte-host').forEach((host) => {
                const idx = Number(host.dataset.idx);
                if (!draft.announcements[idx]) return;
                activePanelEditors.push(
                    mountRichTextEditor(host, {
                        value: draft.announcements[idx].summary,
                        preset: 'compact',
                        minHeight: '72px',
                        placeholder: 'Brief details of this announcement...',
                        ariaLabel: `Announcement ${idx + 1} details`,
                        onChange: (html) => {
                            if (draft.announcements[idx]) {
                                draft.announcements[idx].summary = html;
                                schedulePreviewRefresh();
                            }
                        }
                    })
                );
            });

            bindSortableList(panelEl.querySelector('#wb-news-list'), {
                onReorder: (from, to) => {
                    arrayMove(draft.announcements, from, to);
                    renderEditorPanel();
                    refreshPreviewNow();
                }
            });

            panelEl.querySelectorAll('#wb-news-list [data-move-up]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx > 0) {
                        arrayMove(draft.announcements, idx, idx - 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('#wb-news-list [data-move-down]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.closest('[data-sort-item]').dataset.sortIndex);
                    if (idx < draft.announcements.length - 1) {
                        arrayMove(draft.announcements, idx, idx + 1);
                        renderEditorPanel();
                        refreshPreviewNow();
                    }
                });
            });

            panelEl.querySelectorAll('.wb-remove-news').forEach((btn) => {
                btn.addEventListener('click', () => {
                    draft.announcements.splice(Number(btn.dataset.idx), 1);
                    renderEditorPanel();
                    refreshPreviewNow();
                });
            });

            activePanelEditors.push(
                mountRichTextEditor(panelEl.querySelector('#wb-rte-admissions-note'), {
                    value: draft.admissions_note,
                    preset: 'compact',
                    minHeight: '68px',
                    placeholder: 'Share admission dates, assessment requirements, or tour scheduling...',
                    ariaLabel: 'Admissions notice details',
                    onChange: (html) => { draft.admissions_note = html; schedulePreviewRefresh(); }
                }),
                mountRichTextEditor(panelEl.querySelector('#wb-rte-footer-note'), {
                    value: draft.footer_note,
                    preset: 'inline',
                    minHeight: '42px',
                    placeholder: 'Accredited Member \u00b7 All rights reserved.',
                    ariaLabel: 'Custom footer note',
                    onChange: (html) => { draft.footer_note = html; schedulePreviewRefresh(); }
                })
            );

            bindDirectFields(panelEl);
        }
    }

    function bindDirectFields(panelEl) {
        panelEl.querySelectorAll('[data-wb-field]').forEach((el) => {
            el.addEventListener('input', () => {
                draft[el.dataset.wbField] = el.value;
                schedulePreviewRefresh();
            });
        });
    }

    // ========================================================================
    // MOUNT WEBSITE BUILDER STUDIO SHELL (5 Subtabs + Live Preview)
    // ========================================================================
    const initialPreset = getWebsitePreset(draft.preset);

    bodyEl.innerHTML = `
        <div class="wb-studio">
            <!-- Studio Action Header -->
            <div class="surface-card p-3 p-md-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
                    <div class="min-w-0">
                        <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                            <h2 class="h5 fw-semibold text-white mb-0">School Website Builder</h2>
                            <span id="wb-publish-pill" class="wb-status-pill ${draft.is_published ? 'wb-status-live' : ''}">
                                ${draft.is_published ? 'Published Live' : 'Draft Mode'}
                            </span>
                            <span id="wb-dirty-badge" class="wb-status-pill wb-status-dirty d-none">Unsaved changes</span>
                        </div>
                        <p class="small text-muted-ink mb-0">
                            Customize your public school website theme, typography, cards, layout, and visual identity with live drag-and-drop preview.
                        </p>
                    </div>

                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="form-check form-switch me-2 mb-0" title="Publish website publicly on your school domain">
                            <input class="form-check-input" type="checkbox" id="wbPublishSwitch" ${draft.is_published ? 'checked' : ''} />
                            <label class="form-check-label small text-white" for="wbPublishSwitch">Published Live</label>
                        </div>
                        <button type="button" id="wb-open-asanshay-showcase" class="btn btn-ghost-minimal btn-sm text-warning" title="Open Shadcn Asanshay Components Playground">
                            <i class="fa-solid fa-wand-magic-sparkles me-1" aria-hidden="true"></i> UI Playground
                        </button>
                        <button type="button" id="wb-open-fullscreen" class="btn btn-ghost-minimal btn-sm">
                            <i class="fa-solid fa-expand me-1" aria-hidden="true"></i> Full Preview
                        </button>
                        <a href="/?preview=public" target="_blank" rel="noopener" class="btn btn-ghost-minimal btn-sm" title="Open saved public website in new tab">
                            <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
                        </a>
                        <button type="button" id="wb-save-btn" class="btn btn-primary-minimal btn-sm px-3 py-2">
                            <i class="fa-solid fa-cloud-arrow-up me-1" aria-hidden="true"></i> Save Website
                        </button>
                    </div>
                </div>
            </div>

            <!-- 2-Column Studio Body -->
            <div class="row g-4 align-items-start">
                <!-- Left Column: Tabbed Customizer -->
                <div class="col-xl-5 col-lg-5">
                    <div class="surface-card overflow-hidden">
                        <div class="wb-subtabs" role="tablist" aria-label="Website Builder sections">
                            <button type="button" class="wb-subtab active" data-wb-tab="design" role="tab" aria-selected="true" title="Themes, Colors, Typography & Card Architecture">
                                <i class="fa-solid fa-swatchbook" aria-hidden="true"></i>
                                <span>Themes &amp; Style</span>
                            </button>
                            <button type="button" class="wb-subtab" data-wb-tab="hero" role="tab" aria-selected="false" title="Hero Layout, Photos & About Story">
                                <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                <span>Hero &amp; Story</span>
                            </button>
                            <button type="button" class="wb-subtab" data-wb-tab="cards" role="tab" aria-selected="false" title="Drag-and-Drop Cards: Stats, Pillars, Programs & Testimonials">
                                <i class="fa-solid fa-shapes" aria-hidden="true"></i>
                                <span>Cards &amp; Elements</span>
                            </button>
                            <button type="button" class="wb-subtab" data-wb-tab="layout" role="tab" aria-selected="false" title="Drag to reorder Homepage Sections">
                                <i class="fa-solid fa-bars-staggered" aria-hidden="true"></i>
                                <span>Page Layout</span>
                            </button>
                            <button type="button" class="wb-subtab" data-wb-tab="contact" role="tab" aria-selected="false" title="Bulletins, Admissions & Campus Enquiries">
                                <i class="fa-solid fa-bullhorn" aria-hidden="true"></i>
                                <span>News &amp; Contact</span>
                            </button>
                        </div>

                        <div id="wb-editor-panel" class="p-3 p-md-4 wb-editor-scroll"></div>
                    </div>
                </div>

                <!-- Right Column: Live WYSIWYG Preview -->
                <div class="col-xl-7 col-lg-7">
                    <div class="wb-preview-shell">
                        <div class="wb-browser-bar">
                            <div class="wb-browser-dots" aria-hidden="true">
                                <span class="asanshay-dot asanshay-dot--red"></span>
                                <span class="asanshay-dot asanshay-dot--yellow"></span>
                                <span class="asanshay-dot asanshay-dot--green"></span>
                            </div>
                            <div class="wb-browser-url font-mono-subtle">
                                <i class="fa-solid fa-lock me-1 text-subtle-ink" aria-hidden="true"></i>
                                ${escapeHtml(tenant.subdomain)}.${escapeHtml(tenant.base_domain || window.location.hostname.replace(/^[^.]+\./, '') || 'lobey.local')}
                            </div>
                            <div class="d-flex align-items-center gap-1">
                                ${renderWindowBadge({ id: 'wb-preview-preset-badge', label: initialPreset.name, dots: false, pip: true, status: draft.is_published ? 'live' : '', variant: 'glass' })}
                                <div class="wb-vp-toggle" role="group" aria-label="Preview viewport">
                                    <button type="button" class="wb-vp-btn active" data-vp="desktop" title="Desktop preview">
                                        <i class="fa-solid fa-desktop" aria-hidden="true"></i>
                                    </button>
                                    <button type="button" class="wb-vp-btn" data-vp="mobile" title="Mobile preview">
                                        <i class="fa-solid fa-mobile-screen" aria-hidden="true"></i>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div class="wb-preview-stage" id="wb-preview-stage">
                            <div class="wb-preview-frame" id="wb-live-preview-host"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Bind Studio Shell Controls
    bodyEl.querySelector('#wbPublishSwitch')?.addEventListener('change', (e) => {
        draft.is_published = e.target.checked;
        updateDirtyIndicator();
    });

    bodyEl.querySelector('#wb-open-asanshay-showcase')?.addEventListener('click', openAsanshayShowcaseModal);
    bodyEl.querySelector('#wb-open-fullscreen')?.addEventListener('click', openFullscreenPreview);

    bodyEl.querySelector('#wb-save-btn')?.addEventListener('click', (e) => {
        saveWebsiteConfig(e.currentTarget);
    });

    bodyEl.querySelectorAll('.wb-subtab').forEach((btn) => {
        btn.addEventListener('click', () => {
            activePanel = btn.dataset.wbTab;
            renderEditorPanel();
        });
    });

    bodyEl.querySelectorAll('.wb-vp-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            previewViewport = btn.dataset.vp;
            bodyEl.querySelectorAll('.wb-vp-btn').forEach((b) => b.classList.toggle('active', b === btn));
            const frame = bodyEl.querySelector('#wb-live-preview-host');
            frame?.classList.toggle('is-mobile', previewViewport === 'mobile');
        });
    });

    renderEditorPanel();
    refreshPreviewNow();
}
