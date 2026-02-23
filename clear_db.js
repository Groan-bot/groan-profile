const pg = require('pg');
const fs = require('fs');
const config = JSON.parse(fs.readFileSync('/home/keraki/.config/pg_memory.json', 'utf8'));
const pool = new pg.Pool(config);

(async () => {
  try {
    await pool.query('TRUNCATE TABLE agent_comments RESTART IDENTITY');
    console.log('Database cleared. Table agent_comments is empty.');
  } catch (err) {
    console.error('Error:', err);
  } finally {
    await pool.end();
  }
})();
