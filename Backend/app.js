const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt silently ignores anything past 72 bytes
const TOKEN_TTL = '2h';
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$.{53}$/;
// Checked against when the username doesn't exist, so that case takes as long as a real one.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

function isNonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

// Accounts created before passwords were hashed still hold plain text.
// Compare those in constant time, so the response time leaks nothing.
function plainTextMatches(given, stored) {
    if (!isNonEmptyString(stored)) {
        return false;
    }
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(stored).digest();
    return crypto.timingSafeEqual(a, b);
}

function createApp({ db, jwtSecret, allowedOrigins, loginLimit = 10 }) {
    if (!jwtSecret) {
        throw new Error('createApp needs a jwtSecret');
    }

    const app = express();
    app.disable('x-powered-by');
    app.use(cors({ origin: allowedOrigins }));
    app.use(bodyParser.json({ limit: '10kb' }));

    // Only failed logins count, so a user who keeps getting it right is never blocked.
    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: loginLimit,
        skipSuccessfulRequests: true,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: 'Too many failed login attempts, try again later',
    });

    const signupLimiter = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 20,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: 'Too many signups from this address, try again later',
    });

    function requireAuth(req, res, next) {
        const header = req.get('Authorization') || '';
        const [scheme, token] = header.split(' ');
        if (scheme !== 'Bearer' || !token) {
            return res.status(401).send('Login required');
        }
        try {
            req.user = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
            next();
        } catch {
            res.status(401).send('Login required');
        }
    }

    // Login Endpoint
    app.post('/login', loginLimiter, async (req, res) => {
        const { username, password } = req.body;

        if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
            return res.status(400).send('Username and password are required');
        }

        try {
            const user = await db.findUserByUsername(username);
            if (!user) {
                await bcrypt.compare(password, DUMMY_HASH);
                return res.status(401).send('Invalid username or password');
            }

            const stored = user.Password;
            let validPassword;
            if (BCRYPT_HASH.test(stored)) {
                validPassword = await bcrypt.compare(password, stored);
            } else {
                validPassword = plainTextMatches(password, stored);
                if (validPassword) {
                    await db.updatePassword(user.Username, await bcrypt.hash(password, BCRYPT_ROUNDS));
                }
            }

            if (!validPassword) {
                return res.status(401).send('Invalid username or password');
            }

            const token = jwt.sign({ sub: user.Username }, jwtSecret, { algorithm: 'HS256', expiresIn: TOKEN_TTL });
            res.json({ token, name: user.Name, username: user.Username, elo: user.Score });
        } catch (err) {
            console.error('Database query error: ', err);
            res.status(500).send('Internal Server Error');
        }
    });

    // Signup Endpoint
    app.post('/signup', signupLimiter, async (req, res) => {
        const { name, username, password } = req.body;

        if (!isNonEmptyString(name) || !isNonEmptyString(username) || !isNonEmptyString(password)) {
            return res.status(400).send('Name, username, and password are required');
        }
        if (password.length < MIN_PASSWORD_LENGTH) {
            return res.status(400).send(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        }
        if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
            return res.status(400).send(`Password must be at most ${MAX_PASSWORD_BYTES} bytes`);
        }

        try {
            // Check if the user already exists
            if (await db.findUserByUsername(username)) {
                return res.status(400).send('User already exists');
            }

            const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
            await db.createUser({ name, username, password: passwordHash });

            res.status(201).send('User registered successfully');
        } catch (err) {
            console.error('Error during user registration:', err);
            res.status(500).send('Internal Server Error');
        }
    });

    // Endpoint to fetch questions
    app.get('/question2', requireAuth, async (req, res) => {
        try {
            const questions = await db.getCalculusQuestions();

            if (questions.length > 0) {
                res.json(questions);
            } else {
                res.status(404).send('No questions found');
            }
        } catch (err) {
            console.error('Error fetching questions:', err);
            res.status(500).send('Internal Server Error');
        }
    });

    return app;
}

module.exports = { createApp };
