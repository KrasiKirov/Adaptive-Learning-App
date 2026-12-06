const { test, describe } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const bcrypt = require('bcrypt');
const { createApp } = require('../app');
const { createFakeDb } = require('./fakeDb');

const SECRET = 'test-secret';
const ORIGIN = 'http://localhost:5173';

function setup({ users = [], questions = [{ id: 1, question: 'd/dx x^2?' }], loginLimit } = {}) {
    const db = createFakeDb({ users, questions });
    const app = createApp({ db, jwtSecret: SECRET, allowedOrigins: [ORIGIN], loginLimit });
    return { db, app };
}

async function hashedUser(username, password) {
    return { Name: username.toUpperCase(), Username: username, Password: await bcrypt.hash(password, 4) };
}

describe('signup', () => {
    test('stores a bcrypt hash, never the plain password', async () => {
        const { app, db } = setup();
        await request(app).post('/signup').send({ name: 'Ada', username: 'ada', password: 'correct horse' }).expect(201);
        const stored = db.rows[0].Password;
        assert.notStrictEqual(stored, 'correct horse');
        assert.ok(await bcrypt.compare('correct horse', stored));
    });

    test('rejects passwords shorter than 8 characters', async () => {
        const { app, db } = setup();
        await request(app).post('/signup').send({ name: 'Ada', username: 'ada', password: 'short' }).expect(400);
        assert.strictEqual(db.rows.length, 0);
    });

    test('rejects passwords longer than 72 bytes (bcrypt ignores the rest)', async () => {
        const { app, db } = setup();
        await request(app).post('/signup').send({ name: 'Ada', username: 'ada', password: 'a'.repeat(73) }).expect(400);
        assert.strictEqual(db.rows.length, 0);
    });
});

describe('login', () => {
    test('accepts the right password and returns a token with the profile', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')] });
        const res = await request(app).post('/login').send({ username: 'ada', password: 'correct horse' }).expect(200);
        assert.deepStrictEqual(
            { name: res.body.name, username: res.body.username, elo: res.body.elo },
            { name: 'ADA', username: 'ada', elo: 15 },
        );
        assert.strictEqual(typeof res.body.token, 'string');
    });

    test('rejects the wrong password', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')] });
        await request(app).post('/login').send({ username: 'ada', password: 'wrong horse' }).expect(401);
    });

    test('never returns the stored password hash', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')] });
        const res = await request(app).post('/login').send({ username: 'ada', password: 'correct horse' }).expect(200);
        assert.ok(!JSON.stringify(res.body).includes('$2'));
    });

    test('logs in an existing plain-text account and upgrades it to a hash', async () => {
        const { app, db } = setup({ users: [{ Name: 'Old', Username: 'old', Password: 'legacy-pass' }] });
        await request(app).post('/login').send({ username: 'old', password: 'legacy-pass' }).expect(200);
        assert.notStrictEqual(db.rows[0].Password, 'legacy-pass');
        assert.ok(await bcrypt.compare('legacy-pass', db.rows[0].Password));
    });

    test('a wrong password on a plain-text account fails and leaves it unchanged', async () => {
        const { app, db } = setup({ users: [{ Name: 'Old', Username: 'old', Password: 'legacy-pass' }] });
        await request(app).post('/login').send({ username: 'old', password: 'nope-nope' }).expect(401);
        assert.strictEqual(db.rows[0].Password, 'legacy-pass');
    });

    test('blocks further attempts after too many failures', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')], loginLimit: 3 });
        for (let i = 0; i < 3; i++) {
            await request(app).post('/login').send({ username: 'ada', password: 'guess' + i }).expect(401);
        }
        await request(app).post('/login').send({ username: 'ada', password: 'correct horse' }).expect(429);
    });
});

describe('questions', () => {
    test('requires a login token', async () => {
        const { app } = setup();
        await request(app).get('/question2').expect(401);
    });

    test('rejects a token signed with another secret', async () => {
        const { app } = setup();
        const jwt = require('jsonwebtoken');
        const forged = jwt.sign({ sub: 'ada' }, 'not-the-secret');
        await request(app).get('/question2').set('Authorization', `Bearer ${forged}`).expect(401);
    });

    test('returns questions with a valid login token', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')] });
        const login = await request(app).post('/login').send({ username: 'ada', password: 'correct horse' });
        const res = await request(app).get('/question2').set('Authorization', `Bearer ${login.body.token}`).expect(200);
        assert.strictEqual(res.body.length, 1);
    });
});

describe('CORS', () => {
    test('allows the frontend origin', async () => {
        const { app } = setup();
        const res = await request(app).options('/login').set('Origin', ORIGIN).set('Access-Control-Request-Method', 'POST');
        assert.strictEqual(res.headers['access-control-allow-origin'], ORIGIN);
    });

    test('does not allow other websites', async () => {
        const { app } = setup();
        const res = await request(app).options('/login').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
        assert.strictEqual(res.headers['access-control-allow-origin'], undefined);
    });
});

describe('input validation', () => {
    test('rejects non-string credentials', async () => {
        const { app } = setup({ users: [await hashedUser('ada', 'correct horse')] });
        await request(app).post('/login').send({ username: 'ada', password: { $gt: '' } }).expect(400);
        await request(app).post('/signup').send({ name: 'X', username: ['x'], password: 'correct horse' }).expect(400);
    });
});

test('an account with no stored password cannot be logged into', async () => {
    const { app } = setup({ users: [{ Name: 'Empty', Username: 'empty', Password: null }] });
    await request(app).post('/login').send({ username: 'empty', password: 'null' }).expect(401);
});
