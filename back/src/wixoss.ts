import sql from "better-sqlite3";
import moment from "moment";
import { Server } from "socket.io";
import { socketInterface } from "./server/socket";
import chat from "./server/chat";

// ===== DATABASE SETUP =====
const db = new sql("wixoss.db");
db.pragma("journal_mode = WAL");

// ===== CONSTANTS =====
const MAX_LOSSES = 3;
const START_LIVES = 7;
const REGISTRATION_DEADLINE = new Date('2026-12-02 23:59:59 EST'); // Dec 2nd 11:59PM EST
const GAME_START = new Date('2026-12-03 20:03:00 EST'); // Dec 3rd 9PM EST
const TICK_TIME = '20:03'; // 9PM EST daily

// ===== TYPES =====
export type Player = {
  username: string;
  wish: string;
  wins: number;
  losses: number;
  lastOpponent: string | null;
  reversed_wish: string;
};

export type ReversalPrompt = {
  loser: string;
  winner: string;
  wish: string;
  asAdmin: boolean; // true when assigned to an admin because the winner is offline
};

export type BattlePlayer = {
  name: string;
  lives: number;
};

export type Battle = {
  id: number;
  round: string;
  startDay: number;
  endDay?: number;
  ticks: number;
  players: [BattlePlayer, BattlePlayer];
  winner?: string;
  dateCreated: Date;
};

export type GameState = {
  gameStarted: boolean;
  currentDay: number;
  currentRound: number;
  champion: string | null;
  championDay: number | null;
  registrationOpen: boolean;
};

// ===== DATABASE SCHEMA =====
const TABLE_PLAYERS = `CREATE TABLE IF NOT EXISTS 'wixoss_players' (
  'username' VARCHAR(20) NOT NULL PRIMARY KEY,
  'wish' TEXT NOT NULL,
  'wins' INT DEFAULT 0,
  'losses' INT DEFAULT 0,
  'lastOpponent' VARCHAR(20),
  'reversed_wish' TEXT NOT NULL DEFAULT '',
  'dateJoined' DATETIME DEFAULT CURRENT_TIMESTAMP,
  'dateUpdated' DATETIME DEFAULT CURRENT_TIMESTAMP
);`;

const TABLE_BATTLES = `CREATE TABLE IF NOT EXISTS 'wixoss_battles' (
  'id' INTEGER PRIMARY KEY AUTOINCREMENT,
  'player1' VARCHAR(20) NOT NULL,
  'player2' VARCHAR(20) NOT NULL,
  'player1Lives' INT NOT NULL,
  'player2Lives' INT NOT NULL,
  'startDay' INT NOT NULL,
  'endDay' INT,
  'winner' VARCHAR(20),
  'ticks' INT DEFAULT 0,
  'round' VARCHAR(50),
  'dateCreated' DATETIME DEFAULT CURRENT_TIMESTAMP,
  'dateUpdated' DATETIME DEFAULT CURRENT_TIMESTAMP
);`;

const TABLE_STATE = `CREATE TABLE IF NOT EXISTS 'wixoss_state' (
  'key' VARCHAR(50) PRIMARY KEY,
  'value' TEXT,
  'dateUpdated' DATETIME DEFAULT CURRENT_TIMESTAMP
);`;

// ===== WIXOSS GAME CLASS =====
export class WixossGame {
  private players: Player[] = [];
  private battles: Battle[] = [];
  private waiting: string[] = [];
  private state: GameState = {
    gameStarted: false,
    currentDay: 0,
    currentRound: 0,
    champion: null,
    championDay: null,
    registrationOpen: true,
  };
  private io: Server | null = null;
  private battleSeq = 0;
  // loser username -> username currently holding the reversal prompt (null = nobody online)
  private reversalAssignees = new Map<string, string | null>();
  private assigningReversals = false;
  private lastReversalCheck = 0;

  constructor() {
    this.initDatabase();
    this.loadState();
  }

  // ===== DATABASE METHODS =====
  private initDatabase() {
    db.prepare(TABLE_PLAYERS).run();
    db.prepare(TABLE_BATTLES).run();
    db.prepare(TABLE_STATE).run();

    // Migration: add reversed_wish to existing wixoss_players tables
    const playerCols = db.prepare(`PRAGMA table_info(wixoss_players)`).all() as { name: string }[];
    if (!playerCols.some(c => c.name === 'reversed_wish')) {
      db.prepare(`ALTER TABLE wixoss_players ADD COLUMN reversed_wish TEXT NOT NULL DEFAULT ''`).run();
    }

    // Initialize state if empty
    const stateCount = db.prepare(`SELECT COUNT(*) as count FROM wixoss_state`).get() as { count: number };
    if (stateCount.count === 0) {
      db.prepare(`INSERT INTO wixoss_state (key, value) VALUES
        ('gameStarted', 'false'),
        ('currentDay', '0'),
        ('currentRound', '0'),
        ('champion', ''),
        ('championDay', '0'),
        ('registrationOpen', 'true')
      `).run();
    }
  }

  private loadState() {
    const getState = (key: string) => {
      const result = db.prepare(`SELECT value FROM wixoss_state WHERE key = ?`).get(key) as { value: string } | undefined;
      return result?.value || '';
    };

    this.state = {
      gameStarted: getState('gameStarted') === 'true',
      currentDay: parseInt(getState('currentDay')) || 0,
      currentRound: parseInt(getState('currentRound')) || 0,
      champion: getState('champion') || null,
      championDay: parseInt(getState('championDay')) || null,
      registrationOpen: getState('registrationOpen') === 'true',
    };

    // Load players from database
    this.players = db.prepare(`SELECT * FROM wixoss_players`).all() as Player[];

    // Load active battles
    const activeBattles = db.prepare(`SELECT * FROM wixoss_battles WHERE winner IS NULL`).all() as any[];
    this.battles = activeBattles.map(b => ({
      id: b.id,
      round: b.round,
      startDay: b.startDay,
      endDay: b.endDay,
      ticks: b.ticks,
      players: [
        { name: b.player1, lives: b.player1Lives },
        { name: b.player2, lives: b.player2Lives }
      ],
      winner: b.winner,
      dateCreated: new Date(b.dateCreated)
    }));

    // Calculate waiting list (alive players not in battles)
    const inBattle = new Set(this.battles.flatMap(b => b.players.map(p => p.name)));
    this.waiting = this.getAlivePlayers()
      .filter(p => !inBattle.has(p.username))
      .map(p => p.username);
  }

  private saveState() {
    const setState = (key: string, value: string) => {
      db.prepare(`
        INSERT INTO wixoss_state (key, value, dateUpdated) VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = ?, dateUpdated = CURRENT_TIMESTAMP
      `).run(key, value, value);
    };

    setState('gameStarted', this.state.gameStarted.toString());
    setState('currentDay', this.state.currentDay.toString());
    setState('currentRound', this.state.currentRound.toString());
    setState('champion', this.state.champion || '');
    setState('championDay', (this.state.championDay || 0).toString());
    setState('registrationOpen', this.state.registrationOpen.toString());
  }

  // ===== PUBLIC API =====
  setIO(io: Server) {
    this.io = io;
  }

  registerPlayer(username: string, wish: string): { success: boolean; message: string } {
    if (!this.state.registrationOpen) {
      return { success: false, message: 'Registration is closed.' };
    }

    if (this.state.gameStarted) {
      return { success: false, message: 'Game has already started.' };
    }

    if (this.hasRegistered(username)) {
      return { success: false, message: 'You have already registered.' };
    }

    if (wish.length < 1 || wish.length > 500) {
      return { success: false, message: 'Wish must be between 1 and 500 characters.' };
    }

    try {
      db.prepare(`
        INSERT INTO wixoss_players (username, wish, wins, losses)
        VALUES (?, ?, 0, 0)
      `).run(username, wish);

      this.players.push({
        username,
        wish,
        wins: 0,
        losses: 0,
        lastOpponent: null,
        reversed_wish: ''
      });

      return { success: true, message: 'Successfully registered for WIXOSS!' };
    } catch (err) {
      return { success: false, message: 'Registration failed.' };
    }
  }

  hasRegistered(username: string): boolean {
    return this.players.some(p => p.username === username);
  }

  getPlayer(username: string): Player | undefined {
    return this.players.find(p => p.username === username);
  }

  getAllPlayers(): Player[] {
    return [...this.players];
  }

  getAlivePlayers(): Player[] {
    return this.players.filter(p => p.losses < MAX_LOSSES);
  }

  getActiveBattles(): Battle[] {
    return [...this.battles];
  }

  getAllBattlesFromDB(): Battle[] {
    const allBattles = db.prepare(`SELECT * FROM wixoss_battles ORDER BY id DESC`).all() as any[];
    return allBattles.map(b => ({
      id: b.id,
      round: b.round,
      startDay: b.startDay,
      endDay: b.endDay,
      ticks: b.ticks,
      players: [
        { name: b.player1, lives: b.player1Lives },
        { name: b.player2, lives: b.player2Lives }
      ],
      winner: b.winner,
      dateCreated: new Date(b.dateCreated)
    }));
  }

  getState(): GameState {
    return { ...this.state };
  }

  getGameData() {
    return {
      state: this.getState(),
      players: this.getAllPlayers(),
      activeBattles: this.getActiveBattles(),
      waiting: [...this.waiting],
      stats: {
        totalPlayers: this.players.length,
        alivePlayers: this.getAlivePlayers().length,
        activeBattles: this.battles.length,
        waitingPlayers: this.waiting.length,
      }
    };
  }

  // ===== GAME LOGIC =====
  startGame() {
    if (this.state.gameStarted) {
      return { success: false, message: 'Game already started' };
    }

    if (this.players.length < 2) {
      return { success: false, message: 'Need at least 2 players to start' };
    }

    this.state.gameStarted = true;
    this.state.registrationOpen = false;
    this.state.currentDay = 0;
    this.state.currentRound = 1;

    // Shuffle and set all players as waiting
    this.waiting = this.shuffle(this.players.map(p => p.username));
    this.tick();
    this.saveState();
    this.broadcastState();
    
    this.sendSystemMessage(`BATTORU! ${this.players.length} players enter, only one will have their wish granted! (Check Card Icon In Header)`);

    return { success: true, message: 'Game started!' };
  }

  tick() {
    if (!this.state.gameStarted || this.state.champion) {
      return;
    }

    // 1. Matchmaking: pair up waiting players
    this.matchPlayers();

    // 2. Fight: process all active battles
    const eliminated = this.processBattles();

    // 3. Eliminated players' wishes get reversed by whoever beat them (announced once submitted)
    if (eliminated.length > 0) {
      this.assignReversals();
    }

    // 4. Check for champion
    const alive = this.getAlivePlayers();
    if (this.battles.length === 0 && alive.length <= 1) {
      if (alive.length === 1) {
        this.state.champion = alive[0].username;
        this.state.championDay = this.state.currentDay;
        this.sendSystemMessage(`👑 ${alive[0].username} has won the WIXOSS tournament! Their wish has been granted: "${alive[0].wish}"`);
      } else {
        this.sendSystemMessage(`🎴 The WIXOSS tournament has ended with no victor.`);
      }
      this.saveState();
    }

    // 5. Advance to next day
    this.state.currentDay++;
    this.saveState();
    this.broadcastState();
  }

  private matchPlayers() {
    if (this.waiting.length < 2) return;

    const lastOppMap = new Map<string, string | null>(
      this.players.map(p => [p.username, p.lastOpponent])
    );
    const aliveCount = this.getAlivePlayers().length;

    let i = 0;
    while (i < this.waiting.length) {
      const a = this.waiting[i];

      // Find a valid opponent (not their last opponent, unless only 2 alive)
      const j = this.waiting.findIndex((b, k) =>
        k > i && (aliveCount <= 2 || (lastOppMap.get(a) !== b && lastOppMap.get(b) !== a))
      );

      if (j < 0) {
        i++;
        continue;
      }

      const b = this.waiting[j];

      // Create battle
      this.createBattle(a, b);

      // Remove from waiting
      this.waiting.splice(j, 1);
      this.waiting.splice(i, 1);
    }
  }

  private createBattle(player1: string, player2: string) {
    const result = db.prepare(`
      INSERT INTO wixoss_battles (player1, player2, player1Lives, player2Lives, startDay, round, ticks)
      VALUES (?, ?, 7, 7, ?, ?, 0)
    `).run(player1, player2, this.state.currentDay, `Round ${this.state.currentRound}`);

    const battle: Battle = {
      id: Number(result.lastInsertRowid),
      round: `Round ${this.state.currentRound}`,
      startDay: this.state.currentDay,
      ticks: 0,
      players: [
        { name: player1, lives: START_LIVES },
        { name: player2, lives: START_LIVES }
      ],
      dateCreated: new Date()
    };
    //this.sendSystemMessage(`${player1} and ${player2} have started a batoru!`); Might be too much spam
    this.battles.push(battle);
    this.battleSeq++;
  }

  private processBattles(): Player[] {
    const eliminated: Player[] = [];
    const order = this.shuffle([...this.battles]);

    for (const battle of order) {
      // Randomly swap order
      if (Math.random() >= 0.5) {
        [battle.players[0], battle.players[1]] = [battle.players[1], battle.players[0]];
      }

      const [A, B] = battle.players;
      const capA = this.getDamageCap(A.name);
      const capB = this.getDamageCap(B.name);

      // Roll damage
      const rollDamage = (lives: number, cap: number) => {
        return Math.min(lives, cap, this.rand(lives));
      };

      const hitsA = rollDamage(A.lives, capA);
      const hitsB = rollDamage(B.lives, capB);

      A.lives -= hitsA;
      B.lives -= hitsB;

      battle.ticks++;

      // Update battle in DB
      db.prepare(`
        UPDATE wixoss_battles
        SET player1Lives = ?, player2Lives = ?, ticks = ?, dateUpdated = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        battle.players[0].name === A.name ? A.lives : B.lives,
        battle.players[0].name === A.name ? B.lives : A.lives,
        battle.ticks,
        battle.id
      );

      // Check for winner
      let loser: BattlePlayer | null = null;
      let winner: BattlePlayer | null = null;

      if (A.lives <= 0 && B.lives <= 0) {
        // Tie breaker - whoever took more damage loses
        loser = hitsA > hitsB ? A : B;
        winner = loser === A ? B : A;
      } else if (A.lives <= 0) {
        loser = A;
        winner = B;
      } else if (B.lives <= 0) {
        loser = B;
        winner = A;
      }

      if (loser && winner) {
        const loserPlayer = this.players.find(p => p.username === loser!.name)!;
        const winnerPlayer = this.players.find(p => p.username === winner!.name)!;

        loserPlayer.losses++;
        winnerPlayer.wins++;
        loserPlayer.lastOpponent = winner.name;
        winnerPlayer.lastOpponent = loser.name;
        this.sendSystemMessage(`${winner.name} has beaten ${loser.name}!`);
        // Update DB
        db.prepare(`
          UPDATE wixoss_players
          SET wins = ?, losses = ?, lastOpponent = ?, dateUpdated = CURRENT_TIMESTAMP
          WHERE username = ?
        `).run(loserPlayer.wins, loserPlayer.losses, loserPlayer.lastOpponent, loserPlayer.username);

        db.prepare(`
          UPDATE wixoss_players
          SET wins = ?, losses = ?, lastOpponent = ?, dateUpdated = CURRENT_TIMESTAMP
          WHERE username = ?
        `).run(winnerPlayer.wins, winnerPlayer.losses, winnerPlayer.lastOpponent, winnerPlayer.username);

        // End battle
        battle.winner = winner.name;
        battle.endDay = this.state.currentDay;

        db.prepare(`
          UPDATE wixoss_battles
          SET winner = ?, endDay = ?, dateUpdated = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(winner.name, this.state.currentDay, battle.id);

        // Remove from active battles
        this.battles = this.battles.filter(b => b.id !== battle.id);

        // Add winner to waiting
        this.waiting.push(winner.name);

        // Add loser to waiting if still alive
        if (loserPlayer.losses < MAX_LOSSES) {
          this.waiting.push(loser.name);
        } else {
          eliminated.push(loserPlayer);
        }
      }
    }

    // If all battles resolved and players are waiting, start new round
    if (this.battles.length === 0 && this.waiting.length > 1) {
      this.state.currentRound++;
    }

    return eliminated;
  }

  private getDamageCap(username: string): number {
    const player = this.players.find(p => p.username === username);
    if (!player) return 4;

    const battleCount = player.wins + player.losses;
    return 4 + battleCount; // First battle cap is 4, increases by 1 each battle
  }

  private rand(n: number): number {
    return Math.floor(Math.random() * (n + 1));
  }

  private shuffle<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  // ===== WISH REVERSALS =====
  private getPendingReversals(): Player[] {
    return this.players.filter(p => p.losses >= MAX_LOSSES && !p.reversed_wish);
  }

  private async getOnlineSockets(): Promise<socketInterface[]> {
    if (!this.io) return [];
    return (await this.io.fetchSockets()) as unknown as socketInterface[];
  }

  private buildPrompt(loser: Player, assignee: string): ReversalPrompt {
    const winner = loser.lastOpponent || '';
    return {
      loser: loser.username,
      winner,
      wish: loser.wish,
      asAdmin: assignee !== winner,
    };
  }

  getPromptsFor(username: string): ReversalPrompt[] {
    if (!username) return [];
    return this.getPendingReversals()
      .filter(p => this.reversalAssignees.get(p.username) === username)
      .map(p => this.buildPrompt(p, username));
  }

  private async sendPromptsToUser(username: string, sockets?: socketInterface[]) {
    const all = sockets ?? (await this.getOnlineSockets());
    const prompts = this.getPromptsFor(username);
    for (const s of all) {
      if (s.username === username && s.accessLevel >= 1) {
        s.emit('wixoss-reverse-prompts', prompts);
      }
    }
  }

  /**
   * Make sure every pending reversal is held by someone online:
   * keep the current holder if online, else the winner, else a random admin (level 5+).
   */
  async assignReversals() {
    if (this.assigningReversals || !this.io) return;
    const pending = this.getPendingReversals();
    if (pending.length === 0 && this.reversalAssignees.size === 0) return;

    this.assigningReversals = true;
    try {
      const sockets = await this.getOnlineSockets();
      const online = new Set(sockets.filter(s => s.username && s.accessLevel >= 1).map(s => s.username));
      const admins = Array.from(new Set(sockets.filter(s => s.username && s.accessLevel >= 5).map(s => s.username)));
      const changed = new Set<string>();

      // Drop entries that are no longer pending
      const pendingNames = new Set(pending.map(p => p.username));
      for (const [loser, holder] of Array.from(this.reversalAssignees.entries())) {
        if (!pendingNames.has(loser)) {
          this.reversalAssignees.delete(loser);
          if (holder) changed.add(holder);
        }
      }

      for (const loser of pending) {
        const current = this.reversalAssignees.get(loser.username) ?? null;
        if (current && online.has(current)) continue;

        let next: string | null = null;
        if (loser.lastOpponent && online.has(loser.lastOpponent)) {
          next = loser.lastOpponent;
        } else if (admins.length > 0) {
          next = admins[Math.floor(Math.random() * admins.length)];
        }

        if (next !== current) {
          this.reversalAssignees.set(loser.username, next);
          if (current) changed.add(current);
          if (next) changed.add(next);
        }
      }

      for (const username of Array.from(changed)) {
        if (online.has(username)) await this.sendPromptsToUser(username, sockets);
      }
    } catch (err) {
      console.log('wixoss assignReversals', err);
    } finally {
      this.assigningReversals = false;
    }
  }

  submitReversal(socket: socketInterface, loserName: string, reversedWish: string): { success: boolean; message: string } {
    const loser = this.players.find(p => p.username === loserName);
    if (!loser || loser.losses < MAX_LOSSES || loser.reversed_wish) {
      return { success: false, message: 'That wish has already been reversed.' };
    }

    const holder = this.reversalAssignees.get(loserName);
    if (holder !== socket.username && socket.accessLevel < 5) {
      return { success: false, message: 'This wish is not yours to reverse.' };
    }

    const text = (reversedWish || '').trim();
    if (text.length < 1 || text.length > 500) {
      return { success: false, message: 'Reversal must be between 1 and 500 characters.' };
    }

    loser.reversed_wish = text;
    db.prepare(`
      UPDATE wixoss_players SET reversed_wish = ?, dateUpdated = CURRENT_TIMESTAMP WHERE username = ?
    `).run(text, loserName);
    this.reversalAssignees.delete(loserName);

    this.sendSystemMessage(
      `💔 ${loser.username} has been eliminated from the WIXOSS tournament by ${loser.lastOpponent}! ` +
      `Their wish: "${loser.wish}" ... has been reversed: "${text}"`
    );
    this.broadcastState();

    if (holder) this.sendPromptsToUser(holder);
    if (socket.username && socket.username !== holder) this.sendPromptsToUser(socket.username);

    return { success: true, message: 'Wish reversed.' };
  }

  // ===== BROADCASTING =====
  private sendSystemMessage(message: string) {
    if (!this.io) return;

    const systemMessage = {
      username: "WIXOSS",
      message: message,
      icon: "default",
      time: moment.utc()
    };

      chat().message(systemMessage, {accessLevel:5});
  }

  broadcastState() {
    if (!this.io) return;
    this.io.emit("wixoss-state", this.getGameData());
  }

  sendStateTo(socket: socketInterface | Server) {
    //console.log(this.getGameData());
    socket.emit("wixoss-state", this.getGameData());
  }

  // ===== SCHEDULER INTEGRATION =====
  checkSchedule() {
    const now = moment();

    // Keep reversal prompts held by someone online (handles logins/disconnects)
    if (Date.now() - this.lastReversalCheck >= 5000) {
      this.lastReversalCheck = Date.now();
      this.assignReversals();
    }

    // Check registration deadline
    if (this.state.registrationOpen && now.isAfter(REGISTRATION_DEADLINE)) {
      this.state.registrationOpen = false;
      this.saveState();
      this.sendSystemMessage('🎴 WIXOSS registration is now closed!');
      this.broadcastState();
    }

    // Check game start
    if (!this.state.gameStarted && now.isAfter(GAME_START) && this.state.registrationOpen === false) {
      this.startGame();
    }

    // Check daily tick (9PM EST)
    if (this.state.gameStarted && !this.state.champion) {
      const hour = now.format('HH:mm');
      const lastTickKey = 'lastTick';
      const lastTick = db.prepare(`SELECT value FROM wixoss_state WHERE key = ?`).get(lastTickKey) as { value: string } | undefined;
      const lastTickDate = lastTick?.value || '';
      const today = now.format('YYYY-MM-DD');

      if (hour === TICK_TIME && lastTickDate !== today) {
        this.tick();
        db.prepare(`
          INSERT INTO wixoss_state (key, value, dateUpdated) VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = ?, dateUpdated = CURRENT_TIMESTAMP
        `).run(lastTickKey, today, today);
      }
    }
  }
}

// ===== SINGLETON =====
let wixossGame = new WixossGame();

export default function () {
  return wixossGame;
}

// ===== SOCKET CONTROLLERS =====
export function registerController(socket: socketInterface, obj: { wish: string }) {
  if (!socket.username || socket.accessLevel < 1) {
    socket.emit("alert", {
      type: "wixoss-register",
      message: "You must be logged in to register for WIXOSS.",
    });
    return;
  }

  const result = wixossGame.registerPlayer(socket.username, obj.wish);

  socket.emit("alert", {
    type: "wixoss-register",
    message: result.message,
  });

  if (result.success) {
    wixossGame.broadcastState();
  }
}

export function getStateController(socket: socketInterface) {
  wixossGame.sendStateTo(socket);
}

export function getPromptsController(socket: socketInterface) {
  socket.emit("wixoss-reverse-prompts", wixossGame.getPromptsFor(socket.username));
}

export function reverseWishController(socket: socketInterface, obj: { loser: string; reversedWish: string }) {
  if (!socket.username || socket.accessLevel < 1) return;

  const result = wixossGame.submitReversal(socket, obj?.loser, obj?.reversedWish);
  if (!result.success) {
    socket.emit("alert", {
      type: "wixoss-reverse",
      message: result.message,
    });
    // Resync in case the prompt is stale
    socket.emit("wixoss-reverse-prompts", wixossGame.getPromptsFor(socket.username));
  }
}

export function adminTickController(socket: socketInterface) {
  if (socket.accessLevel < 5) {
    socket.emit("alert", {
      type: "wixoss-admin",
      message: "Admin access required.",
    });
    return;
  }

  wixossGame.tick();
}

export function adminStartController(socket: socketInterface) {
  if (socket.accessLevel < 4) {
    socket.emit("alert", {
      type: "wixoss-admin",
      message: "Admin access required.",
    });
    return;
  }

  const result = wixossGame.startGame();
  socket.emit("alert", {
    type: "wixoss-admin",
    message: result.message,
  });
}
