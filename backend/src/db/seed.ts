import bcrypt from 'bcryptjs';
import { execute, query, closePool } from './pool';
import { RowDataPacket } from 'mysql2/promise';

export async function seedDatabase(): Promise<void> {
  // Seed demo match
  const existingMatch = await query<RowDataPacket[]>(
    'SELECT id FROM matches WHERE id = ?',
    ['demo']
  );

  if (existingMatch.length === 0) {
    await execute(
      `INSERT INTO matches (id, title, team_a, team_b, status, current_innings, max_overs)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['demo', 'India vs Australia - T20 Live', 'IND', 'AUS', 'live', 1, 20]
    );
    await execute(
      `INSERT INTO innings (match_id, innings_number, batting_team, bowling_team, status)
       VALUES (?, ?, ?, ?, ?)`,
      ['demo', 1, 'IND', 'AUS', 'in_progress']
    );
    console.log('Seeded demo match.');
  }

  // Seed default admin user if not exists
  const adminEmail = 'admin@krikbuzz.live';
  const existingAdmin = await query<RowDataPacket[]>(
    'SELECT id FROM users WHERE email = ?',
    [adminEmail]
  );

  if (existingAdmin.length === 0) {
    const hash = await bcrypt.hash('Admin123!', 10);
    await execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ['Match Admin', adminEmail, hash, 'admin']
    );
    console.log('Seeded admin user: admin@krikbuzz.live / Admin123!');
  }
}

if (require.main === module) {
  seedDatabase()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await closePool();
      process.exit(1);
    });
}
