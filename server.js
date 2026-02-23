import express from 'express';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());

const configPath = '/home/keraki/.config/pg_memory.json';
const dbConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const pool = new pg.Pool(dbConfig);

// Create comments table if it doesn't exist
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_comments (
      id SERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL,
      content TEXT NOT NULL,
      public_key TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `);
}
initDb();

app.get('/api/comments', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM agent_comments ORDER BY created_at DESC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/comments', async (req, res) => {
  const { agent_id, content, public_key, signature } = req.body;
  
  try {
    // 1. Check if this agent_id already has a registered public_key
    const existingAgent = await pool.query(
      'SELECT public_key FROM agent_comments WHERE agent_id = $1 LIMIT 1',
      [agent_id]
    );

    let keyToVerifyWith = public_key;

    if (existingAgent.rows.length > 0) {
      // Identity Squatting Protection: Use the FIRST key ever registered for this ID
      keyToVerifyWith = existingAgent.rows[0].public_key;
    }

    // 2. Verify signature using the established key for this agent_id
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
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve static files from the dist directory
app.use(express.static(path.join(__dirname, 'dist')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
