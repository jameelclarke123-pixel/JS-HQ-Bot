// SQLite database (a single file, club.db, created automatically).
// Uses the SQLite built into Node.js, so nothing extra needs to be compiled.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const DB_FILE = process.env.DB_PATH || 'club.db';

// First run on a new persistent volume (DB_PATH): copy the existing club.db from the
// project into it once, so no data is lost. After that the volume copy is the real one.
if (process.env.DB_PATH) {
  try {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    if (!fs.existsSync(DB_FILE) && fs.existsSync('club.db') && path.resolve('club.db') !== path.resolve(DB_FILE)) {
      for (const ext of ['', '-wal', '-shm']) {
        if (fs.existsSync(`club.db${ext}`)) fs.copyFileSync(`club.db${ext}`, `${DB_FILE}${ext}`);
      }
      console.log(`Copied existing club.db to ${DB_FILE}`);
    }
  } catch (err) {
    console.error('Could not copy the existing database:', err.message);
  }
}

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  guild_id TEXT, key TEXT, value TEXT, PRIMARY KEY (guild_id, key)
);
CREATE TABLE IF NOT EXISTS players (
  guild_id TEXT, user_id TEXT, main_pos TEXT, backup_pos TEXT, joined_at INTEGER,
  PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, name TEXT, active INTEGER DEFAULT 1, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS matchdays (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, message_id TEXT,
  title TEXT, kickoff TEXT, created_by TEXT, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS chatter_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, text TEXT, created_by TEXT
);
CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT,
  days TEXT, post_time TEXT, tz TEXT, title TEXT, kickoff TEXT, ping TEXT,
  created_by TEXT, last_run TEXT
);
CREATE TABLE IF NOT EXISTS availability (
  matchday_id INTEGER, user_id TEXT, status TEXT, PRIMARY KEY (matchday_id, user_id)
);
CREATE TABLE IF NOT EXISTS lineups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, message_id TEXT,
  title TEXT, kickoff TEXT, formation TEXT, manager_id TEXT, season_id INTEGER, created_at INTEGER, matchday_id INTEGER
);
CREATE TABLE IF NOT EXISTS lineup_slots (
  lineup_id INTEGER, slot TEXT, user_id TEXT, PRIMARY KEY (lineup_id, slot)
);
CREATE TABLE IF NOT EXISTS attendance (
  lineup_id INTEGER, user_id TEXT, status TEXT, late_time TEXT, PRIMARY KEY (lineup_id, user_id)
);
CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, message_id TEXT,
  lineup_id INTEGER, closes_at INTEGER, closed INTEGER DEFAULT 0, season_id INTEGER
);
CREATE TABLE IF NOT EXISTS votes (
  poll_id INTEGER, voter_id TEXT, nominee_id TEXT, PRIMARY KEY (poll_id, voter_id)
);
CREATE TABLE IF NOT EXISTS awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, user_id TEXT, type TEXT,
  season_id INTEGER, lineup_id INTEGER, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, user_id TEXT, gamertag TEXT, position TEXT,
  experience TEXT, availability TEXT, status TEXT DEFAULT 'pending', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS ea_matches (
  guild_id TEXT, match_id TEXT, match_type TEXT, ts INTEGER, opponent TEXT,
  goals_for INTEGER, goals_against INTEGER, result TEXT, season_id INTEGER, posted INTEGER DEFAULT 0,
  PRIMARY KEY (guild_id, match_id)
);
CREATE TABLE IF NOT EXISTS ea_match_players (
  guild_id TEXT, match_id TEXT, name TEXT, pos TEXT, rating REAL, goals INTEGER, assists INTEGER,
  mom INTEGER, saves INTEGER, tackles INTEGER DEFAULT 0, interceptions INTEGER DEFAULT 0, redcards INTEGER DEFAULT 0, manual_redcards INTEGER DEFAULT 0,
  PRIMARY KEY (guild_id, match_id, name)
);
CREATE TABLE IF NOT EXISTS ea_links (
  guild_id TEXT, user_id TEXT, ea_name TEXT, PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS fantasy_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  lineup_id INTEGER NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  locked_at INTEGER
);
CREATE TABLE IF NOT EXISTS fantasy_picks (
  round_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  slot TEXT,
  PRIMARY KEY (round_id, user_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_fantasy_picks_user ON fantasy_picks(round_id, user_id);
CREATE TABLE IF NOT EXISTS fantasy_player_scores (
  round_id INTEGER NOT NULL,
  match_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  points REAL NOT NULL DEFAULT 0,
  breakdown TEXT,
  PRIMARY KEY (round_id, match_id, player_id)
);
CREATE TABLE IF NOT EXISTS fantasy_processed_matches (
  round_id INTEGER NOT NULL,
  match_id TEXT NOT NULL,
  processed_at INTEGER NOT NULL,
  PRIMARY KEY (round_id, match_id)
);
`);

// Upgrade existing databases without losing saved match history.
const playerCols = db.prepare('PRAGMA table_info(ea_match_players)').all().map((c) => c.name);
for (const [name, type] of [['tackles', 'INTEGER DEFAULT 0'], ['interceptions', 'INTEGER DEFAULT 0'], ['redcards', 'INTEGER DEFAULT 0'], ['manual_redcards', 'INTEGER DEFAULT 0']]) {
  if (!playerCols.includes(name)) db.exec(`ALTER TABLE ea_match_players ADD COLUMN ${name} ${type}`);
}

// Manager-entered red cards are kept separately so the next EA sync cannot overwrite them.
db.exec(`CREATE TABLE IF NOT EXISTS ea_manual_redcards (guild_id TEXT, match_id TEXT, player_name TEXT, count INTEGER DEFAULT 1, entered_by TEXT, entered_at INTEGER, PRIMARY KEY (guild_id, match_id, player_name))`);

// upgrade older databases (v1 -> v2): lineups can be linked to an availability post
const lineupCols = db.prepare('PRAGMA table_info(lineups)').all().map((c) => c.name);
if (!lineupCols.includes('matchday_id')) db.exec('ALTER TABLE lineups ADD COLUMN matchday_id INTEGER');

module.exports = db;
