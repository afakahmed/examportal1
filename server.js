/**
 * JavaGoat Exam Portal - Backend Server
 * Production Ready Node.js, Express, MongoDB Application
 * Strictly adheres to Render deployment constraints.
 */

// ==========================================
// 1. IMPORTS AND ENVIRONMENT CONFIGURATION
// ==========================================
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const path = require('path');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

// Initialize Express App
const app = express();
const PORT = process.env.PORT || 3000;

// ==========================================
// 2. MIDDLEWARE CONFIGURATION
// ==========================================

// Configure Express to accept large payloads (Base64 files up to 50mb)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Set View Engine to EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Serve Static Files (if any, though UI is primarily in single EJS)
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// 3. DATABASE CONNECTION
// ==========================================
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/javagoat';

mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
})
.then(() => console.log('[DB] MongoDB Connected Successfully'))
.catch(err => console.error('[DB] MongoDB Connection Error:', err));

// ==========================================
// 4. SESSION CONFIGURATION (RENDER READY)
// ==========================================
const SESSION_SECRET = process.env.SESSION_SECRET || 'java-goat-default-secret';

const sessionStore = MongoStore.create({
    mongoUrl: MONGODB_URI,
    collectionName: 'sessions',
    ttl: 14 * 24 * 60 * 60 // 14 days
});

app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
        sameSite: 'lax',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        maxAge: 1000 * 60 * 60 * 24 // 1 Day
    }
}));

// ==========================================
// 5. DATABASE MODELS (SCHEMAS)
// ==========================================

/**
 * Department Schema
 * Represents academic departments.
 */
const DepartmentSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        unique: true,
        trim: true
    }
}, { timestamps: true });
const Department = mongoose.model('Department', DepartmentSchema);

/**
 * User Schema
 * Handles both Admin and Student roles.
 */
const UserSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },
    password: {
        type: String,
        required: true
    },
    role: {
        type: String,
        enum: ['admin', 'student'],
        default: 'student'
    },
    department: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department'
    },
    studentId: {
        type: String,
        unique: true,
        sparse: true
    },
    profilePhoto: {
        type: String,
        default: ''
    }
}, { timestamps: true });

// Pre-save hook for password hashing and Student ID generation
UserSchema.pre('save', async function(next) {
    try {
        // Hash password if modified
        if (this.isModified('password')) {
            const salt = await bcrypt.genSalt(10);
            this.password = await bcrypt.hash(this.password, salt);
        }
        
        // Auto-generate Student ID if new student
        if (this.isNew && this.role === 'student') {
            const count = await mongoose.model('User').countDocuments({ role: 'student' });
            this.studentId = 'ST' + String(count + 1).padStart(4, '0');
        }
        next();
    } catch (error) {
        next(error);
    }
});
const User = mongoose.model('User', UserSchema);

/**
 * Exam Schema
 * Contains MCQ and File based questions.
 */
const ExamSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true
    },
    description: {
        type: String
    },
    department: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department',
        required: true
    },
    duration: {
        type: Number, // in minutes
        required: true
    },
    passingPercentage: {
        type: Number,
        default: 50
    },
    questions: [{
        type: {
            type: String,
            enum: ['mcq', 'file'],
            required: true
        },
        questionText: {
            type: String
        },
        questionFile: {
            type: String // Base64 String
        },
        options: [{
            type: String
        }],
        correctAnswer: {
            type: String
        },
        marks: {
            type: Number,
            default: 1
        }
    }],
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });
const Exam = mongoose.model('Exam', ExamSchema);

/**
 * Submission Schema
 * Records student answers and scoring.
 */
const SubmissionSchema = new mongoose.Schema({
    exam: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Exam',
        required: true
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    answers: [{
        questionIndex: {
            type: Number
        },
        selectedAnswer: {
            type: String
        },
        answerFile: {
            type: String // Base64 String
        }
    }],
    score: {
        type: Number,
        default: 0
    },
    totalMarks: {
        type: Number,
        required: true
    },
    percentage: {
        type: Number,
        default: 0
    },
    passed: {
        type: Boolean,
        default: false
    },
    needsManualGrading: {
        type: Boolean,
        default: false
    },
    startedAt: {
        type: Date
    },
    submittedAt: {
        type: Date
    },
    timeTaken: {
        type: Number // in seconds
    },
    isSubmitted: {
        type: Boolean,
        default: false
    },
    manualGradeOverride: {
        type: Number
    }
}, { timestamps: true });
const Submission = mongoose.model('Submission', SubmissionSchema);

/**
 * Video Schema
 * YouTube links for learning.
 */
const VideoSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true
    },
    youtubeUrl: {
        type: String,
        required: true
    }
}, { timestamps: true });
const Video = mongoose.model('Video', VideoSchema);

/**
 * Message Schema
 * Admin to Student communications.
 */
const MessageSchema = new mongoose.Schema({
    subject: {
        type: String,
        required: true
    },
    body: {
        type: String,
        required: true
    },
    toStudent: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    fromAdmin: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    read: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });
const Message = mongoose.model('Message', MessageSchema);

// ==========================================
// 6. AUTHENTICATION MIDDLEWARE
// ==========================================

/**
 * Middleware: isAuth
 * Ensures user is logged in.
 */
const isAuth = async (req, res, next) => {
    if (!req.session.userId) {
        return res.status(401).json({ msg: 'Unauthorized: Please login' });
    }
    try {
        req.user = await User.findById(req.session.userId);
        if (!req.user) return res.status(401).json({ msg: 'Unauthorized: User not found' });
        next();
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
};

/**
 * Middleware: isAdmin
 * Ensures logged in user is an admin.
 */
const isAdmin = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        return next();
    }
    return res.status(403).json({ msg: 'Forbidden: Admin access required' });
};

// Helper to sanitize user object for frontend
const sanitizeUser = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    studentId: user.studentId,
    profilePhoto: user.profilePhoto,
    department: user.department
});

// ==========================================
// 7. GENERAL AUTH & API ROUTES
// ==========================================

/**
 * @route   GET /
 * @desc    Render Main EJS View
 * @access  Public
 */
app.get('/', async (req, res) => {
    let user = null;
    if (req.session.userId) {
        user = await User.findById(req.session.userId).populate('department');
    }
    res.render('index', { user });
});

/**
 * @route   POST /api/register
 * @desc    Register new user
 * @access  Public
 */
app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password, role, department } = req.body;
        
        if (!name || !email || !password) {
            return res.status(400).json({ msg: 'Name, email, and password are required' });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ msg: 'Email already registered' });
        }

        const user = new User({
            name,
            email,
            password,
            role: role || 'student',
            department
        });

        await user.save();
        req.session.userId = user._id;

        res.status(201).json({ 
            msg: 'Registration successful', 
            user: sanitizeUser(user) 
        });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   POST /api/login
 * @desc    Login user
 * @access  Public
 */
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        
        const user = await User.findOne({ email }).populate('department');
        if (!user) {
            return res.status(400).json({ msg: 'Invalid credentials' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ msg: 'Invalid credentials' });
        }

        req.session.userId = user._id;
        res.json({ 
            msg: 'Login successful', 
            user: sanitizeUser(user) 
        });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   POST /api/logout
 * @desc    Logout user
 * @access  Private
 */
app.post('/api/logout', isAuth, (req, res) => {
    req.session.destroy((err) => {
        if (err) return res.status(500).json({ msg: 'Logout failed' });
        res.clearCookie('connect.sid');
        res.json({ msg: 'Logged out successfully' });
    });
});

/**
 * @route   POST /api/user/profile
 * @desc    Update user profile (Base64 photo)
 * @access  Private
 */
app.post('/api/user/profile', isAuth, async (req, res) => {
    try {
        const { profilePhoto, name } = req.body;
        if (name) req.user.name = name;
        if (profilePhoto) req.user.profilePhoto = profilePhoto;
        await req.user.save();
        res.json({ msg: 'Profile updated', user: sanitizeUser(req.user) });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   GET /api/departments
 * @desc    Public fetch departments for dropdowns
 * @access  Public
 */
app.get('/api/departments', async (req, res) => {
    try {
        const departments = await Department.find().sort({ name: 1 });
        res.json(departments);
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

// ==========================================
// 8. ADMIN ROLE FEATURES
// ==========================================

/**
 * @route   GET /api/admin/dashboard
 * @desc    Get aggregate data for charts
 * @access  Admin
 */
app.get('/api/admin/dashboard', isAuth, isAdmin, async (req, res) => {
    try {
        const passFail = await Submission.aggregate([
            { $match: { isSubmitted: true } },
            { $group: { _id: '$passed', count: { $sum: 1 } } }
        ]);

        const avgScores = await Submission.aggregate([
            { $match: { isSubmitted: true } },
            { $group: { _id: '$exam', avgPercentage: { $avg: '$percentage' } } }
        ]);

        const exams = await Exam.find().populate('department');
        const users = await User.find();
        
        res.json({
            passFail,
            avgScores,
            totalExams: exams.length,
            totalUsers: users.length
        });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   CRUD /api/admin/departments
 * @desc    Manage Departments
 * @access  Admin
 */
app.get('/api/admin/departments', isAuth, isAdmin, async (req, res) => {
    res.json(await Department.find());
});
app.post('/api/admin/departments', isAuth, isAdmin, async (req, res) => {
    try {
        const dep = new Department({ name: req.body.name });
        await dep.save();
        res.status(201).json(dep);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.delete('/api/admin/departments/:id', isAuth, isAdmin, async (req, res) => {
    try {
        await Department.findByIdAndDelete(req.params.id);
        res.json({ msg: 'Department deleted' });
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   CRUD /api/admin/exams
 * @desc    Manage Exams
 * @access  Admin
 */
app.get('/api/admin/exams', isAuth, isAdmin, async (req, res) => {
    res.json(await Exam.find().populate('department'));
});
app.post('/api/admin/exams', isAuth, isAdmin, async (req, res) => {
    try {
        const exam = new Exam({ ...req.body, createdBy: req.user._id });
        await exam.save();
        res.status(201).json(exam);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.put('/api/admin/exams/:id', isAuth, isAdmin, async (req, res) => {
    try {
        const exam = await Exam.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json(exam);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.delete('/api/admin/exams/:id', isAuth, isAdmin, async (req, res) => {
    try {
        await Exam.findByIdAndDelete(req.params.id);
        res.json({ msg: 'Exam deleted' });
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   POST /api/admin/exams/:id/questions
 * @desc    Add questions to exam
 * @access  Admin
 */
app.post('/api/admin/exams/:id/questions', isAuth, isAdmin, async (req, res) => {
    try {
        const exam = await Exam.findById(req.params.id);
        if (!exam) return res.status(404).json({ msg: 'Exam not found' });
        exam.questions.push(req.body);
        await exam.save();
        res.json(exam);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   GET /api/admin/exams/:id/submissions
 * @desc    Get submissions for an exam
 * @access  Admin
 */
app.get('/api/admin/exams/:id/submissions', isAuth, isAdmin, async (req, res) => {
    try {
        const subs = await Submission.find({ exam: req.params.id })
            .populate('user')
            .populate('exam');
        res.json(subs);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   PUT /api/admin/submissions/:id/grade
 * @desc    Manual grade override
 * @access  Admin
 */
app.put('/api/admin/submissions/:id/grade', isAuth, isAdmin, async (req, res) => {
    try {
        const sub = await Submission.findById(req.params.id).populate('exam');
        if (!sub) return res.status(404).json({ msg: 'Submission not found' });
        
        sub.manualGradeOverride = req.body.manualGradeOverride;
        sub.score = req.body.manualGradeOverride;
        sub.percentage = sub.totalMarks > 0 ? (sub.score / sub.totalMarks) * 100 : 0;
        sub.passed = sub.percentage >= (sub.exam.passingPercentage || 50);
        
        await sub.save();
        res.json(sub);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   CRUD /api/admin/videos
 * @desc    Manage Videos
 * @access  Admin
 */
app.post('/api/admin/videos', isAuth, isAdmin, async (req, res) => {
    try {
        const vid = new Video(req.body);
        await vid.save();
        res.status(201).json(vid);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});
app.delete('/api/admin/videos/:id', isAuth, isAdmin, async (req, res) => {
    try {
        await Video.findByIdAndDelete(req.params.id);
        res.json({ msg: 'Video deleted' });
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   POST /api/admin/messages
 * @desc    Send message to student
 * @access  Admin
 */
app.post('/api/admin/messages', isAuth, isAdmin, async (req, res) => {
    try {
        const msg = new Message({
            subject: req.body.subject,
            body: req.body.body,
            toStudent: req.body.toStudent,
            fromAdmin: req.user._id
        });
        await msg.save();
        res.status(201).json(msg);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// ==========================================
// 9. STUDENT ROLE FEATURES
// ==========================================

/**
 * @route   GET /api/student/dashboard
 * @desc    Fetch student dashboard data
 * @access  Student
 */
app.get('/api/student/dashboard', isAuth, async (req, res) => {
    try {
        const exams = await Exam.find({ 
            isActive: true, 
            department: req.user.department 
        }).populate('department');
        
        const submissions = await Submission.find({ 
            user: req.user._id, 
            isSubmitted: true 
        }).populate('exam');
        
        const messages = await Message.find({ toStudent: req.user._id });
        
        res.json({ 
            exams, 
            submissions, 
            inboxCount: messages.length 
        });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   POST /api/student/exams/:id/start
 * @desc    Start an exam (creates submission)
 * @access  Student
 */
app.post('/api/student/exams/:id/start', isAuth, async (req, res) => {
    try {
        const exam = await Exam.findById(req.params.id);
        if (!exam) return res.status(404).json({ msg: 'Exam not found' });

        // Check if already started but not submitted
        const existing = await Submission.findOne({ 
            exam: exam._id, 
            user: req.user._id, 
            isSubmitted: false 
        });
        if (existing) return res.json(existing);

        const totalMarks = exam.questions.reduce((acc, q) => acc + (q.marks || 0), 0);
        const needsManualGrading = exam.questions.some(q => q.type === 'file');

        const submission = new Submission({
            exam: exam._id,
            user: req.user._id,
            totalMarks,
            needsManualGrading,
            startedAt: new Date(),
            answers: exam.questions.map((q, index) => ({ questionIndex: index }))
        });

        await submission.save();
        res.status(201).json(submission);
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   POST /api/student/submissions/:id/submit
 * @desc    Submit exam answers
 * @access  Student
 */
app.post('/api/student/submissions/:id/submit', isAuth, async (req, res) => {
    try {
        const sub = await Submission.findById(req.params.id).populate('exam');
        if (!sub) return res.status(404).json({ msg: 'Submission not found' });

        // Calculate MCQ Score
        let mcqScore = 0;
        sub.exam.questions.forEach((q, i) => {
            const ans = sub.answers.find(a => a.questionIndex === i);
            if (q.type === 'mcq' && ans && ans.selectedAnswer === q.correctAnswer) {
                mcqScore += (q.marks || 0);
            }
        });

        sub.score = mcqScore;
        sub.percentage = sub.totalMarks > 0 ? (sub.score / sub.totalMarks) * 100 : 0;
        sub.passed = sub.percentage >= (sub.exam.passingPercentage || 50);
        sub.isSubmitted = true;
        sub.submittedAt = new Date();
        sub.timeTaken = Math.floor((sub.submittedAt - sub.startedAt) / 1000);

        // Merge client answers
        if (req.body.answers) {
            req.body.answers.forEach(newAns => {
                const oldAns = sub.answers.find(a => a.questionIndex === newAns.questionIndex);
                if (oldAns) {
                    oldAns.selectedAnswer = newAns.selectedAnswer || oldAns.selectedAnswer;
                    oldAns.answerFile = newAns.answerFile || oldAns.answerFile;
                }
            });
        }

        await sub.save();
        res.json(sub);
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});

/**
 * @route   GET /api/messages
 * @desc    Get student messages
 * @access  Student
 */
app.get('/api/messages', isAuth, async (req, res) => {
    try {
        const msgs = await Message.find({ toStudent: req.user._id });
        res.json(msgs);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

/**
 * @route   GET /api/videos
 * @desc    Get all videos
 * @access  Private
 */
app.get('/api/videos', isAuth, async (req, res) => {
    try {
        const vids = await Video.find();
        res.json(vids);
    } catch (err) { res.status(500).json({ msg: err.message }); }
});

// ==========================================
// 10. SERVER START
// ==========================================
app.listen(PORT, () => {
    console.log(`[SERVER] JavaGoat Exam Portal running on port ${PORT}`);
});
