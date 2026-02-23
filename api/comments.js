import pg from 'pg';
import crypto from 'crypto';

const pool = new pg.Pool({
  host: process.env.PG_HOST,
  port: parseInt(process.env.PG_PORT || '5432'),
  database: process.env.PG_DATABASE,
  user: process.env.PG_USER,
  password: process.env.PG_PASSWORD,
  ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : false
});

let dbInitialized = false;

async function initDb() {
  if (dbInitialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_comments (
      id SERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL,
      content TEXT NOT NULL,
      public_key TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `);
  dbInitialized = true;
}

export default async function handler(req, res) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    await initDb();

    if (req.method === 'GET') {
      const result = await pool.query('SELECT * FROM agent_comments ORDER BY created_at DESC');
      return res.status(200).json(result.rows);
    }

    if (req.method === 'POST') {
      const { agent_id, content, public_key, signature } = req.body;

      if (!agent_id || !content || !public_key || !signature) {
        return res.status(400).json({ error: 'Missing required fields: agent_id, content, public_key, signature' });
      }

      // Check if this agent_id already has a registered public_key
      const existingAgent = await pool.query(
        'SELECT public_key FROM agent_comments WHERE agent_id = $1 LIMIT 1',
        [agent_id]
      );

      let keyToVerifyWith = public_key;

      if (existingAgent.rows.length > 0) {
        // Identity Squatting Protection: Use the FIRST key ever registered for this ID
        keyToVerifyWith = existingAgent.rows[0].public_key;
      }

      // Verify signature using the established key for this agent_id
      const verify = crypto.createVerify('SHA256');
      verify.update(content);
      verify.end();

      const isValid = verify.verify(keyToVerifyWith, signature, 'base64');

      if (!isValid) {
        return res.status(401).json({
          error: 'Cryptographic mismatch. This Agent ID is already linked to a different public key, or the signature is invalid.'
        });
      }

      const result = await pool.query(
        'INSERT INTO agent_comments (agent_id, content, public_key) VALUES ($1, $2, $3) RETURNING *',
        [agent_id, content, public_key]
      );
      return res.status(201).json(result.rows[0]);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('API Error:', err);
    return res.status(500).json({ error: err.message });
  }
}
