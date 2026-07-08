/**
 * JavaGoat Exam Portal - Backend Server
 * Production-ready Node.js, Express, MongoDB (Mongoose) Application
 * Deployed on Render.com
 */

// ==========================================
// 1. IMPORTS AND INITIAL CONFIGURATION
// ==========================================
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ==========================================
// 2. MIDDLEWARE & PAYLOAD CONFIGURATION
// ==========================================
// Configure Express to accept large payloads (Base64 files up to 50mb)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Set EJS as View Engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ==========================================
// 3. DATABASE CONNECTION (MONGODB)
// ==========================================
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/javagoat';
mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
}).then(() => {
    console.log('[DB] MongoDB Connected Successfully');
    seedDatabase(); // Seed initial data on connection
}).catch(err => {
    console.error('[DB] MongoDB Connection Error:', err);
    process.exit(1);
});

// ==========================================
// 4. SESSION CONFIGURATION (RENDER READY)
// ==========================================
const sessionStore = MongoStore.create({
    mongoUrl: MONGODB_URI,
    collectionName: 'sessions',
    ttl: 14 * 24 * 60 * 60 // 14 days
});

app.use(session({
    secret: process.env.SESSION_SECRET || 'javagoatsecret',
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24 * 14,
        sameSite: 'lax',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production'
    }
}));

// ==========================================
// 5. MONGOOSE SCHEMAS & MODELS
// ==========================================

// --- Department Model ---
const departmentSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true }
}, { timestamps: true });
const Department = mongoose.model('Department', departmentSchema);

// --- User Model ---
const userSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['admin', 'student'], default: 'student' },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
    studentId: { type: String, default: null, unique: true, sparse: true },
    profilePhoto: { type: String, default: '' } // Base64 String
}, { timestamps: true });

// Pre-save hook to auto-generate Student IDs formatted as ST0001
userSchema.pre('save', async function(next) {
    if (this.isNew && this.role === 'student') {
        try {
            const lastStudent = await User.findOne({ role: 'student' }).sort({ studentId: -1 });
            if (lastStudent && lastStudent.studentId) {
                const lastNum = parseInt(lastStudent.studentId.replace('ST', ''));
                this.studentId = 'ST' + String(lastNum + 1).padStart(4, '0');
            } else {
                this.studentId = 'ST0001';
            }
        } catch (err) {
            return next(err);
        }
    }
    next();
});
const User = mongoose.model('User', userSchema);

// --- Exam Model ---
const questionSchema = new mongoose.Schema({
    type: { type: String, enum: ['mcq', 'file'], required: true },
    questionText: { type: String, required: true },
    questionFile: { type: String, default: '' }, // Base64 for admin uploaded file questions
    options: { type: [String], default: [] },
    correctAnswer: { type: String, default: '' },
    marks: { type: Number, required: true, default: 0 }
}, { _id: true });

const examSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    duration: { type: Number, required: true, default: 60 }, // in minutes
    passingPercentage: { type: Number, required: true, default: 50 },
    questions: [questionSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });
const Exam = mongoose.model('Exam', examSchema);

// --- Submission Model ---
const answerSchema = new mongoose.Schema({
    questionIndex: { type: Number, required: true },
    selectedAnswer: { type: String, default: '' }, // For MCQ
    answerFile: { type: String, default: '' } // Base64 for Student File Upload
}, { _id: false });

const submissionSchema = new mongoose.Schema({
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    answers: [answerSchema],
    score: { type: Number, default: 0 },
    totalMarks: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },
    passed: { type: Boolean, default: false },
    needsManualGrading: { type: Boolean, default: false },
    startedAt: { type: Date, default: Date.now },
    submittedAt: { type: Date, default: null },
    timeTaken: { type: Number, default: 0 }, // in seconds
    isSubmitted: { type: Boolean, default: false }
}, { timestamps: true });
const Submission = mongoose.model('Submission', submissionSchema);

// --- Video Model ---
const videoSchema = new mongoose.Schema({
    title: { type: String, required: true },
    youtubeUrl: { type: String, required: true }
}, { timestamps: true });
const Video = mongoose.model('Video', videoSchema);

// --- Message Model ---
const messageSchema = new mongoose.Schema({
    subject: { type: String, required: true },
    body: { type: String, required: true },
    toStudent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fromAdmin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isRead: { type: Boolean, default: false }
}, { timestamps: true });
const Message = mongoose.model('Message', messageSchema);

// ==========================================
// 6. AUTHENTICATION MIDDLEWARE
// ==========================================
const isAuth = (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ msg: 'Unauthorized Access' });
    next();
};

const isAdmin = (req, res, next) => {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ msg: 'Admin Access Only' });
    }
    next();
};

// ==========================================
// 7. DATABASE SEEDING FUNCTION
// ==========================================
async function seedDatabase() {
    try {
        const adminExists = await User.findOne({ role: 'admin' });
        if (!adminExists) {
            const admin = new User({
                name: 'JavaGoat Admin',
                email: 'admin@javagoat.com',
                password: await bcrypt.hash('admin123', 10),
                role: 'admin'
            });
            await admin.save();
            console.log('[Seed] Admin created: admin@javagoat.com / admin123');
        }

        const studentExists = await User.findOne({ role: 'student' });
        if (!studentExists) {
            let dept = await Department.findOne({ name: 'Computer Science' });
            if (!dept) dept = await Department.create({ name: 'Computer Science' });

            const student = new User({
                name: 'John Student',
                email: 'student@javagoat.com',
                password: await bcrypt.hash('student123', 10),
                role: 'student',
                department: dept._id
            });
            await student.save(); // Triggers ST0001 hook
            console.log('[Seed] Student created: student@javagoat.com / student123');

            const exam = new Exam({
                title: 'Java Fundamentals',
                description: 'Test your basic Java knowledge',
                department: dept._id,
                duration: 30,
                passingPercentage: 50,
                createdBy: (await User.findOne({ role: 'admin' }))._id,
                isActive: true,
                questions: [
                    {
                        type: 'mcq',
                        questionText: 'What does JVM stand for?',
                        options: ['Java Virtual Machine', 'Java Variable Method', 'Just View Mode', 'None'],
                        correctAnswer: 'Java Virtual Machine',
                        marks: 10
                    },
                    {
                        type: 'file',
                        questionText: 'Upload a .txt file explaining OOP concepts',
                        marks: 10
                    }
                ]
            });
            await exam.save();

            await Video.create({ title: 'Intro to Java', youtubeUrl: 'https://www.youtube.com/watch?v=grEKMHGYyns' });
            const adminId = (await User.findOne({ role: 'admin' }))._id;
            await Message.create({
                subject: 'Welcome!',
                body: 'Welcome to JavaGoat Portal. Start your first exam!',
                toStudent: student._id,
                fromAdmin: adminId
            });
            console.log('[Seed] Exam, Video, and Message seeded.');
        }
    } catch (err) {
        console.error('[Seed] Error:', err);
    }
}

// ==========================================
// 8. GENERAL AUTH & API ROUTES
// ==========================================

// Register
app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password, role, department } = req.body;
        if (!name || !email || !password) return res.status(400).json({ msg: 'Missing required fields' });
        const existing = await User.findOne({ email });
        if (existing) return res.status(400).json({ msg: 'Email already registered' });

        const hashed = await bcrypt.hash(password, 10);
        const user = new User({
            name, email, password: hashed,
            role: role || 'student',
            department: department || null
        });
        await user.save();
        res.status(201).json({ msg: 'User registered successfully' });
    } catch (err) {
        res.status(500).json({ msg: 'Server error', error: err.message });
    }
});

// Login
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ msg: 'Invalid credentials' });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ msg: 'Invalid credentials' });

        req.session.user = {
            id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            studentId: user.studentId,
            profilePhoto: user.profilePhoto
        };
        res.json({ msg: 'Login successful', user: req.session.user });
    } catch (err) {
        res.status(500).json({ msg: 'Server error' });
    }
});

// Logout
app.post('/api/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) return res.status(500).json({ msg: 'Logout failed' });
        res.clearCookie('connect.sid');
        res.json({ msg: 'Logged out successfully' });
    });
});

// Update Profile (Base64 Photo)
app.post('/api/user/profile', isAuth, async (req, res) => {
    try {
        const { profilePhoto, name } = req.body;
        const update = {};
        if (profilePhoto) update.profilePhoto = profilePhoto;
        if (name) update.name = name;

        const user = await User.findByIdAndUpdate(req.session.user.id, update, { new: true });
        req.session.user.name = user.name;
        req.session.user.profilePhoto = user.profilePhoto;
        res.json({ msg: 'Profile updated', user: req.session.user });
    } catch (err) {
        res.status(500).json({ msg: 'Update failed' });
    }
});

// Get Departments (Public)
app.get('/api/departments', async (req, res) => {
    try {
        const depts = await Department.find().sort({ name: 1 });
        res.json(depts);
    } catch (err) {
        res.status(500).json({ msg: 'Failed to fetch departments' });
    }
});

// ==========================================
// 9. ADMIN ROLE FEATURES
// ==========================================

// Admin Dashboard Aggregation
app.get('/api/admin/dashboard', isAdmin, async (req, res) => {
    try {
        const submissions = await Submission.find().populate('exam', 'title');
        const passCount = submissions.filter(s => s.passed).length;
        const failCount = submissions.length - passCount;
        
        // Average scores per exam
        const examScores = {};
        submissions.forEach(s => {
            if (!examScores[s.exam.title]) examScores[s.exam.title] = { total: 0, count: 0 };
            examScores[s.exam.title].total += s.percentage;
            examScores[s.exam.title].count += 1;
        });
        const avgScores = Object.keys(examScores).map(title => ({
            exam: title,
            avg: examScores[title].count ? (examScores[title].total / examScores[title].count).toFixed(2) : 0
        }));

        res.json({
            passCount, failCount, avgScores,
            totalExams: await Exam.countDocuments(),
            totalStudents: await User.countDocuments({ role: 'student' })
        });
    } catch (err) {
        res.status(500).json({ msg: 'Dashboard fetch failed' });
    }
});

// CRUD Departments
app.post('/api/admin/departments', isAdmin, async (req, res) => {
    try {
        const dept = new Department({ name: req.body.name });
        await dept.save();
        res.status(201).json(dept);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.get('/api/admin/departments', isAdmin, async (req, res) => {
    res.json(await Department.find());
});
app.delete('/api/admin/departments/:id', isAdmin, async (req, res) => {
    await Department.findByIdAndDelete(req.params.id);
    res.json({ msg: 'Deleted' });
});

// CRUD Exams
app.post('/api/admin/exams', isAdmin, async (req, res) => {
    try {
        const exam = new Exam({ ...req.body, createdBy: req.session.user.id });
        await exam.save();
        res.status(201).json(exam);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.get('/api/admin/exams', isAdmin, async (req, res) => {
    res.json(await Exam.find().populate('department', 'name'));
});
app.delete('/api/admin/exams/:id', isAdmin, async (req, res) => {
    await Exam.findByIdAndDelete(req.params.id);
    res.json({ msg: 'Exam deleted' });
});

// Post Questions to Exam
app.post('/api/admin/exams/:id/questions', isAdmin, async (req, res) => {
    try {
        const exam = await Exam.findById(req.params.id);
        if (!exam) return res.status(404).json({ msg: 'Exam not found' });
        exam.questions.push(req.body);
        await exam.save();
        res.status(201).json(exam);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// Get Submissions for Exam
app.get('/api/admin/exams/:id/submissions', isAdmin, async (req, res) => {
    try {
        const subs = await Submission.find({ exam: req.params.id }).populate('user', 'name studentId');
        res.json(subs);
    } catch (err) { res.status(500).json({ msg: 'Fetch failed' }); }
});

// Grade Submission (Manual Override)
app.put('/api/admin/submissions/:id/grade', isAdmin, async (req, res) => {
    try {
        const { score, passed } = req.body;
        const sub = await Submission.findById(req.params.id).populate('exam');
        if (!sub) return res.status(404).json({ msg: 'Not found' });
        
        sub.score = score;
        sub.percentage = sub.totalMarks ? (score / sub.totalMarks) * 100 : 0;
        sub.passed = passed !== undefined ? passed : (sub.percentage >= sub.exam.passingPercentage);
        sub.needsManualGrading = false;
        await sub.save();
        res.json(sub);
    } catch (err) { res.status(500).json({ msg: 'Grade update failed' }); }
});

// Send Message
app.post('/api/admin/messages', isAdmin, async (req, res) => {
    try {
        const msg = new Message({
            subject: req.body.subject,
            body: req.body.body,
            toStudent: req.body.toStudent,
            fromAdmin: req.session.user.id
        });
        await msg.save();
        res.status(201).json(msg);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// CRUD Videos
app.post('/api/admin/videos', isAdmin, async (req, res) => {
    try {
        const vid = new Video(req.body);
        await vid.save();
        res.status(201).json(vid);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.get('/api/admin/videos', isAdmin, async (req, res) => {
    res.json(await Video.find());
});
app.delete('/api/admin/videos/:id', isAdmin, async (req, res) => {
    await Video.findByIdAndDelete(req.params.id);
    res.json({ msg: 'Video deleted' });
});

// ==========================================
// 10. STUDENT ROLE FEATURES
// ==========================================

// Student Dashboard
app.get('/api/student/dashboard', isAuth, async (req, res) => {
    try {
        const activeExams = await Exam.find({ isActive: true }).populate('department', 'name');
        const previousSubs = await Submission.find({ user: req.session.user.id, isSubmitted: true }).populate('exam', 'title');
        const inboxCount = await Message.countDocuments({ toStudent: req.session.user.id, isRead: false });
        res.json({ activeExams, previousSubs, inboxCount });
    } catch (err) { res.status(500).json({ msg: 'Dashboard fetch failed' }); }
});

// Start Exam
app.post('/api/student/exams/:id/start', isAuth, async (req, res) => {
    try {
        const exam = await Exam.findById(req.params.id);
        if (!exam) return res.status(404).json({ msg: 'Exam not found' });
        
        const existing = await Submission.findOne({ exam: exam._id, user: req.session.user.id, isSubmitted: false });
        if (existing) return res.json(existing); // Resume

        const totalMarks = exam.questions.reduce((sum, q) => sum + q.marks, 0);
        const needsManual = exam.questions.some(q => q.type === 'file');

        const sub = new Submission({
            exam: exam._id,
            user: req.session.user.id,
            totalMarks,
            needsManualGrading: needsManual,
            answers: exam.questions.map((_, idx) => ({ questionIndex: idx }))
        });
        await sub.save();
        res.status(201).json(sub);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// Submit Exam
app.post('/api/student/submissions/:id/submit', isAuth, async (req, res) => {
    try {
        const sub = await Submission.findById(req.params.id).populate('exam');
        if (!sub) return res.status(404).json({ msg: 'Submission not found' });
        
        sub.answers = req.body.answers || sub.answers;
        sub.submittedAt = new Date();
        sub.timeTaken = Math.floor((sub.submittedAt - sub.startedAt) / 1000);
        sub.isSubmitted = true;

        let autoScore = 0;
        sub.exam.questions.forEach((q, idx) => {
            const ans = sub.answers.find(a => a.questionIndex === idx);
            if (q.type === 'mcq' && ans && ans.selectedAnswer === q.correctAnswer) {
                autoScore += q.marks;
            }
        });

        sub.score = autoScore;
        sub.percentage = sub.totalMarks ? (autoScore / sub.totalMarks) * 100 : 0;
        if (!sub.needsManualGrading) {
            sub.passed = sub.percentage >= sub.exam.passingPercentage;
        }
        
        await sub.save();
        res.json(sub);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// Get Messages & Videos
app.get('/api/messages', isAuth, async (req, res) => {
    const msgs = await Message.find({ toStudent: req.session.user.id }).sort({ createdAt: -1 });
    res.json(msgs);
});
app.get('/api/videos', isAuth, async (req, res) => {
    res.json(await Video.find());
});

// ==========================================
// 11. EJS RENDER ROUTE
// ==========================================
app.get('/', (req, res) => {
    res.render('index', { user: req.session.user || null });
});

// 404 Handler
app.use((req, res) => {
    res.status(404).send('Route not found');
});

// ==========================================
// 12. START SERVER
// ==========================================
app.listen(PORT, () => {
    console.log(`[Server] JavaGoat Exam Portal running on port ${PORT}`);
});
