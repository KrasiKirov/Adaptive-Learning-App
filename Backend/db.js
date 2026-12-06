// SQL Server data access. Every query uses mssql's tagged templates, which
// send values as parameters, so user input is never spliced into SQL.
const sql = require('mssql/msnodesqlv8');

const config = {
    server: 'localhost\\SQLEXPRESS',
    database: 'Questions',
    options: {
        trustedConnection: true
    }
};

async function connect() {
    await sql.connect(config);
}

async function findUserByUsername(username) {
    const result = await sql.query`SELECT Name, Username, Password, Score FROM Users WHERE Username = ${username}`;
    return result.recordset[0] || null;
}

async function createUser({ name, username, password }) {
    await sql.query`INSERT INTO Users (Name, Username, Password) VALUES (${name}, ${username}, ${password})`;
}

async function updatePassword(username, password) {
    await sql.query`UPDATE Users SET Password = ${password} WHERE Username = ${username}`;
}

async function getCalculusQuestions() {
    const result = await sql.query`SELECT * FROM Calculus`;
    return result.recordset;
}

module.exports = { connect, findUserByUsername, createUser, updatePassword, getCalculusQuestions };
