// Deletes ONE feedback ticket (plus its attachments and notifications).
// Usage:  node delete-ticket.js CSPC-2026-W2N4WMJK          (preview only)
//         node delete-ticket.js CSPC-2026-W2N4WMJK --yes    (actually delete)
require('dotenv').config();
const { db } = require('./database/db');

(async () => {
  const ticket = process.argv[2];
  const confirm = process.argv.includes('--yes');
  if (!ticket) { console.log('Usage: node delete-ticket.js <TICKET_NO> [--yes]'); process.exit(1); }

  const fb = await db.get('SELECT id, ticket_no, subject, status FROM feedbacks WHERE ticket_no = ?', [ticket]);
  if (!fb) { console.log('Ticket not found: ' + ticket); await db.pool.end(); return; }
  console.log('Found:', fb);

  if (!confirm) { console.log('Preview only. Add --yes to delete it.'); await db.pool.end(); return; }

  await db.run('DELETE FROM feedback_attachments WHERE feedback_id = ?', [fb.id]);
  await db.run('DELETE FROM student_notifications WHERE feedback_id = ?', [fb.id]);
  await db.run('DELETE FROM student_notif_read WHERE feedback_id = ?', [fb.id]);
  await db.run('DELETE FROM feedbacks WHERE id = ?', [fb.id]);
  console.log('Deleted ticket ' + ticket);
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
