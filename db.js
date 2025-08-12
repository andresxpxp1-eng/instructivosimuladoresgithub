const sql = require('mssql');

const config = {
    user: 'cristian',
    password: 'aeroplaneador',
    server: 'DESKTOP-T8G3CNF', // Ej: DESKTOP-123\SQLSERVER2022
    database: 'proyecto_login',
    options: {
        encrypt: false,
        trustServerCertificate: true
    }
};

module.exports = { sql, config };

