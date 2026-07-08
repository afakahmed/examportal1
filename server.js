require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();

// Database Connection
const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/javagoat';
mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.error('MongoDB connection error:', err));

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

const sessionSecret = process.env.SESSION_SECRET || 'javagoatsecret';
app.use(session({
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({ mongoUrl: mongoUri }),
  cookie: {
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production'
  }
}));

// Models
const Department = mongoose.model('Department', new mongoose.Schema({
  name: { type: String, unique: true, required: true }
}));

const userSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true, required: true },
  password: String,
  role: { type: String, enum: ['admin', 'student'], default: 'student' },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
  studentId: { type: String, unique: true, sparse: true },
  profilePhoto: String,
  wallet: { type: Number, default: 0 }
});

userSchema.pre('save', async function(next) {
  if (this.isNew && this.role === 'student' && !this.studentId) {
    const count = await mongoose.model('User').countDocuments({ role: 'student' });
    this.studentId = 'ST' + String(count + 1).padStart(4, '0');
  }
  next();
});
const User = mongoose.model('User', userSchema);

const Exam = mongoose.model('Exam', new mongoose.Schema({
  title: String,
  description: String,
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
  duration: Number,
  passingPercentage: Number,
  questions: [{
    type: { type: String, enum: ['mcq', 'file'] },
    questionText: String,
    questionFile: String,
    options: [String],
    correctAnswer: String,
    marks: Number
  }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isActive: { type: Boolean, default: true }
}));

const Submission = mongoose.model('Submission', new mongoose.Schema({
  exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  answers: [{
    questionIndex: Number,
    selectedAnswer: String,
    answerFile: String
  }],
  score: Number,
  totalMarks: Number,
  percentage: Number,
  passed: Boolean,
  needsManualGrading: Boolean,
  startedAt: Date,
  submittedAt: Date,
  timeTaken: Number,
  isSubmitted: { type: Boolean, default: false }
}));

const Video = mongoose.model('Video', new mongoose.Schema({
  title: String,
  youtubeUrl: String
}));

const Message = mongoose.model('Message', new mongoose.Schema({
  subject: String,
  body: String,
  toStudent: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  fromAdmin: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  read: { type: Boolean, default: false }
}));

// Auth Middleware
const isAuth = (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ msg: 'Unauthorized' });
  next();
};
const isAdmin = (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ msg: 'Unauthorized' });
  User.findById(req.session.userId).then(user => {
    if (user.role !== 'admin') return res.status(403).json({ msg: 'Forbidden' });
    req.user = user;
    next();
  });
};

// Root Render
app.get('/', async (req, res) => {
  if (req.session.userId) {
    const user = await User.findById(req.session.userId).select('-password');
    res.render('index', { user: user ? user.toJSON() : null });
  } else {
    res.render('index', { user: null });
  }
});

// A. General Auth & APIs
app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password, role, department } = req.body;
    const hashed = await bcrypt.hash(password, 10);
    const user = new User({ name, email, password: hashed, role, department });
    await user.save();
    res.status(201).json({ msg: 'Registered successfully' });
  } catch (e) { res.status(400).json({ msg: e.message }); }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ msg: 'User not found' });
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: 'Invalid credentials' });
    req.session.userId = user._id;
    res.json({ user: user.toJSON() });
  } catch (e) { res.status(400).json({ msg: e.message }); }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ msg: 'Logged out' });
});

app.post('/api/user/profile', isAuth, async (req, res) => {
  try {
    const { profilePhoto } = req.body;
    const user = await User.findByIdAndUpdate(req.session.userId, { profilePhoto }, { new: true }).select('-password');
    res.json(user);
  } catch (e) { res.status(400).json({ msg: e.message }); }
});

app.get('/api/departments', async (req, res) => {
  res.json(await Department.find());
});

// B. Admin Role Features
app.get('/api/admin/dashboard', isAdmin, async (req, res) => {
  const subs = await Submission.find().populate('exam');
  const passCount = subs.filter(s => s.passed).length;
  const failCount = subs.length - passCount;
  const avgScore = subs.length ? subs.reduce((a, b) => a + (b.percentage || 0), 0) / subs.length : 0;
  res.json({ passCount, failCount, avgScore, totalExams: await Exam.countDocuments() });
});

app.post('/api/admin/departments', isAdmin, async (req, res) => {
  try { const dep = new Department(req.body); await dep.save(); res.status(201).json(dep); } catch(e) { res.status(400).json({msg:e.message}); }
});
app.get('/api/admin/departments', isAdmin, async (req, res) => res.json(await Department.find()));
app.put('/api/admin/departments/:id', isAdmin, async (req, res) => res.json(await Department.findByIdAndUpdate(req.params.id, req.body, { new: true })));
app.delete('/api/admin/departments/:id', isAdmin, async (req, res) => res.json(await Department.findByIdAndDelete(req.params.id)));

app.post('/api/admin/exams', isAdmin, async (req, res) => {
  try { const exam = new Exam({ ...req.body, createdBy: req.session.userId }); await exam.save(); res.status(201).json(exam); } catch(e) { res.status(400).json({msg:e.message}); }
});
app.get('/api/admin/exams', isAdmin, async (req, res) => res.json(await Exam.find().populate('department')));
app.put('/api/admin/exams/:id', isAdmin, async (req, res) => res.json(await Exam.findByIdAndUpdate(req.params.id, req.body, { new: true })));
app.delete('/api/admin/exams/:id', isAdmin, async (req, res) => res.json(await Exam.findByIdAndDelete(req.params.id)));

app.post('/api/admin/exams/:id/questions', isAdmin, async (req, res) => {
  const exam = await Exam.findById(req.params.id);
  if (!exam) return res.status(404).json({ msg: 'Exam not found' });
  exam.questions.push(req.body);
  await exam.save();
  res.status(201).json(exam);
});

app.get('/api/admin/exams/:id/submissions', isAdmin, async (req, res) => {
  res.json(await Submission.find({ exam: req.params.id }).populate('user'));
});

app.put('/api/admin/submissions/:id/grade', isAdmin, async (req, res) => {
  const { score } = req.body;
  const sub = await Submission.findById(req.params.id);
  if (!sub) return res.status(404).json({ msg: 'Submission not found' });
  const exam = await Exam.findById(sub.exam);
  sub.score = score;
  sub.percentage = (score / sub.totalMarks) * 100;
  sub.passed = sub.percentage >= exam.passingPercentage;
  sub.isSubmitted = true;
  await sub.save();
  res.json(sub);
});

app.post('/api/admin/videos', isAdmin, async (req, res) => {
  try { const vid = new Video(req.body); await vid.save(); res.status(201).json(vid); } catch(e) { res.status(400).json({msg:e.message}); }
});
app.get('/api/admin/videos', isAdmin, async (req, res) => res.json(await Video.find()));
app.delete('/api/admin/videos/:id', isAdmin, async (req, res) => res.json(await Video.findByIdAndDelete(req.params.id)));

app.post('/api/admin/messages', isAdmin, async (req, res) => {
  try { const msg = new Message({ ...req.body, fromAdmin: req.session.userId }); await msg.save(); res.status(201).json(msg); } catch(e) { res.status(400).json({msg:e.message}); }
});

app.get('/api/students', isAdmin, async (req, res) => res.json(await User.find({ role: 'student' }).select('-password')));

// C. Student Role Features
app.get('/api/student/dashboard', isAuth, async (req, res) => {
  const user = await User.findById(req.session.userId);
  const activeExams = await Exam.find({ isActive: true, department: user.department });
  const subs = await Submission.find({ user: req.session.userId });
  const inboxCount = await Message.countDocuments({ toStudent: req.session.userId, read: false });
  res.json({ activeExams, subs, inboxCount });
});

app.post('/api/student/exams/:id/start', isAuth, async (req, res) => {
  const exam = await Exam.findById(req.params.id);
  if (!exam) return res.status(404).json({ msg: 'Exam not found' });
  const totalMarks = exam.questions.reduce((acc, q) => acc + q.marks, 0);
  const needsManualGrading = exam.questions.some(q => q.type === 'file');
  const sub = new Submission({
    exam: exam._id, user: req.session.userId, totalMarks, needsManualGrading,
    startedAt: new Date(), answers: exam.questions.map((_, i) => ({ questionIndex: i }))
  });
  await sub.save();
  res.status(201).json(sub);
});

app.post('/api/student/submissions/:id/submit', isAuth, async (req, res) => {
  const { answers } = req.body;
  const sub = await Submission.findById(req.params.id).populate('exam');
  if (!sub) return res.status(404).json({ msg: 'Submission not found' });
  sub.answers = answers;
  sub.submittedAt = new Date();
  sub.timeTaken = Math.round((sub.submittedAt - sub.startedAt) / 60000);
  sub.isSubmitted = true;

  let score = 0;
  sub.exam.questions.forEach((q, i) => {
    const ans = answers.find(a => a.questionIndex === i);
    if (q.type === 'mcq' && ans && ans.selectedAnswer === q.correctAnswer) score += q.marks;
  });

  if (!sub.needsManualGrading) {
    sub.score = score;
    sub.percentage = (score / sub.totalMarks) * 100;
    sub.passed = sub.percentage >= sub.exam.passingPercentage;
  }
  await sub.save();
  res.json(sub);
});

app.get('/api/messages', isAuth, async (req, res) => res.json(await Message.find({ toStudent: req.session.userId })));
app.get('/api/videos', isAuth, async (req, res) => res.json(await Video.find()));
app.get('/api/exams/:id', isAuth, async (req, res) => res.json(await Exam.findById(req.params.id)));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
