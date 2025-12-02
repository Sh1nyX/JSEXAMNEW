import mysql from 'mysql2/promise';

const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: 'gagaga',
  database: 'shop_db',
  port: 3306
});

export default pool;