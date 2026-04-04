import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Save/Update AI report
router.post('/', (req, res) => {
  try {
    const r = req.body;
    db.prepare(`
      INSERT INTO ai_reports (id, type, title, prompt, system_prompt, reply, status, error_message, created_at)
      VALUES (@id, @type, @title, @prompt, @system_prompt, @reply, @status, @error_message, @created_at)
      ON CONFLICT(id) DO UPDATE SET
        type=excluded.type, title=excluded.title, prompt=excluded.prompt,
        system_prompt=excluded.system_prompt, reply=excluded.reply, status=excluded.status,
        error_message=excluded.error_message, created_at=excluded.created_at
    `).run(r);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Update AI report reply
router.patch('/:id', (req, res) => {
  try {
    const { reply, status, error_message } = req.body;
    db.prepare('UPDATE ai_reports SET reply = ?, status = ?, error_message = ? WHERE id = ?')
      .run(reply ?? null, status, error_message ?? null, req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get AI reports list
router.get('/', (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const rows = db.prepare(`
      SELECT * FROM ai_reports ORDER BY created_at DESC LIMIT ?
    `).all(limit);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get single AI report
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM ai_reports WHERE id = ?').get(req.params.id);
    if (!row) return res.json(null);
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Delete AI report
router.delete('/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM ai_reports WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all AI reports (for migration)
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM ai_reports').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
