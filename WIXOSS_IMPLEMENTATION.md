# WIXOSS Battle Tournament Implementation

## Overview
A battle tournament minigame integrated into the Cynomystica chat application. Registered users can enter their wish and battle for a chance to have it granted. The tournament runs automatically with one tick per day at 9PM EST.

## Implementation Summary

### Backend ([back/src/wixoss.ts](back/src/wixoss.ts))
- **Single-file implementation** containing all game logic, database operations, and socket controllers
- **Separate SQLite database** (`wixoss.db`) - easy to remove after the event
- **Three database tables**:
  - `wixoss_players` - Player registrations with wishes, wins, losses
  - `wixoss_battles` - Active and completed battles with lives tracking
  - `wixoss_state` - Game state (started, current day, champion, etc.)

#### Game Mechanics
- **3 losses = elimination** (MAX_LOSSES = 3)
- **7 starting lives** per battle (START_LIVES = 7)
- **Damage cap system**: First battle max 4 damage, increases by 1 per battle
- **Random matchmaking**: Avoids last opponent when possible
- **Automatic scheduling**: Registration closes Dec 2nd 11:59PM EST, game starts Dec 3rd 9PM EST
- **Daily ticks**: One tick per day at 9PM EST, battles progress until a champion is crowned

#### Socket Events
- `wixoss-register` - Register a player with their wish
- `wixoss-get-state` - Request current game state
- `wixoss-admin-tick` - Admin-only manual tick
- `wixoss-admin-start` - Admin-only manual game start
- `wixoss-state` - Broadcast game state to all clients

### Frontend

#### Components Created
1. **[front/src/lib/wixoss/WixossContainer.svelte](front/src/lib/wixoss/WixossContainer.svelte)**
   - Main tournament view with battles and player standings
   - Live updating via socket events
   - Sortable player table
   - Battle visualization with life pips

2. **[front/src/lib/wixoss/WixossRegister.svelte](front/src/lib/wixoss/WixossRegister.svelte)**
   - Registration form for entering wishes
   - Validates registration status and game state
   - 500 character limit on wishes

3. **[front/src/lib/wixoss/WixossPrompt.svelte](front/src/lib/wixoss/WixossPrompt.svelte)**
   - Auto-popup for logged-in users who haven't registered
   - Dismissible with localStorage persistence
   - Shows during registration period only

4. **[front/src/lib/wixoss/types.ts](front/src/lib/wixoss/types.ts)**
   - TypeScript type definitions shared between components

#### Integration Points
- **Header**: Added game controller icon button ([front/src/lib/header/Header.svelte](front/src/lib/header/Header.svelte:110))
- **Main App**: Added WixossPrompt to show registration modal ([front/src/routes/+page.svelte](front/src/routes/+page.svelte:73))
- **Socket Init**: WIXOSS state sent on connection ([back/src/init/ioInit.ts](back/src/init/ioInit.ts:168))
- **Cycle System**: WIXOSS scheduler checked every second ([back/src/server/cycle.ts](back/src/server/cycle.ts:67))

## Key Features

### For Users
✅ Register with a wish (1-500 characters)
✅ View live tournament brackets and player standings
✅ See battle progress with life pip visualization
✅ System messages in chat when players are eliminated
✅ Auto-popup registration prompt for logged-in users

### For Admins
✅ Manual tick command via socket (`wixoss-admin-tick`)
✅ Manual start command via socket (`wixoss-admin-start`)
✅ All state persisted in separate database
✅ Easy to remove after event (just delete wixoss.db and UI)

### System Messages
- Registration closed notification
- Tournament start announcement
- Player elimination notifications (with their wish)
- Champion crowned with granted wish announcement

## Timeline

### Dec 2nd, 11:59PM EST
- Registration automatically closes
- System message: "🎴 WIXOSS registration is now closed!"

### Dec 3rd, 9:00PM EST
- Game automatically starts
- System message: "🎴 WIXOSS Battle Tournament has begun! X players enter, only one will have their wish granted!"
- First round of battles created

### Daily at 9:00PM EST
- One tick processes all active battles
- New battles are created from waiting players
- Eliminated players trigger system messages: "💔 [player] has been eliminated from the WIXOSS tournament! Their wish: [wish]"

### Tournament End
- When only one player remains
- System message: "👑 [player] has won the WIXOSS tournament! Their wish has been granted: [wish]"

## Database Schema

### wixoss_players
```sql
CREATE TABLE 'wixoss_players' (
  'username' VARCHAR(20) NOT NULL PRIMARY KEY,
  'wish' TEXT NOT NULL,
  'wins' INT DEFAULT 0,
  'losses' INT DEFAULT 0,
  'lastOpponent' VARCHAR(20),
  'dateJoined' DATETIME DEFAULT CURRENT_TIMESTAMP,
  'dateUpdated' DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### wixoss_battles
```sql
CREATE TABLE 'wixoss_battles' (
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
);
```

### wixoss_state
```sql
CREATE TABLE 'wixoss_state' (
  'key' VARCHAR(50) PRIMARY KEY,
  'value' TEXT,
  'dateUpdated' DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

## Testing Checklist

### Backend
- [ ] Server starts without errors
- [ ] wixoss.db is created on first run
- [ ] Socket events are registered in ioInit
- [ ] checkSchedule() runs in cycle every second

### Frontend
- [ ] Game controller icon appears in header
- [ ] Clicking icon opens WIXOSS modal
- [ ] Modal displays tournament state correctly
- [ ] Registration form appears when logged in and registration open

### Registration Flow
- [ ] Logged-in user sees registration prompt popup
- [ ] Can enter wish (1-500 chars)
- [ ] Submit sends socket event and shows alert
- [ ] Prompt can be dismissed and doesn't reappear
- [ ] Can't register twice
- [ ] Can't register after deadline

### Game Flow
- [ ] Admin can manually start game with `wixoss-admin-start`
- [ ] Players are shuffled and matched correctly
- [ ] Admin can manually tick with `wixoss-admin-tick`
- [ ] Battles process and lives decrease
- [ ] Winners/losers updated correctly
- [ ] Eliminated players show in chat with system message
- [ ] Champion is crowned when one player remains

### UI/UX
- [ ] Battle cards show live life pips
- [ ] Player table sorts correctly
- [ ] Player status tags (fighting/alive/out) display correctly
- [ ] Wishes are truncated with ellipsis in table
- [ ] Mobile responsive layout works

## Admin Commands (via browser console)

```javascript
// Get current state
socket.emit('wixoss-get-state');

// Manually start game (requires admin access level 4+)
socket.emit('wixoss-admin-start');

// Manually tick (requires admin access level 4+)
socket.emit('wixoss-admin-tick');

// Listen for state updates
socket.on('wixoss-state', (data) => console.log(data));
```

## Removal After Event

To completely remove the WIXOSS feature:

### Backend
1. Delete `back/src/wixoss.ts`
2. Delete `wixoss.db` (or keep for records)
3. Remove imports from `back/src/init/ioInit.ts`
4. Remove `wixoss().checkSchedule()` from `back/src/server/cycle.ts`

### Frontend
1. Delete `front/src/lib/wixoss/` folder
2. Remove import and icon button from `front/src/lib/header/Header.svelte`
3. Remove `<WixossPrompt />` from `front/src/routes/+page.svelte`

## Notes

- All dates/times are in EST timezone
- The game uses moment.js for date handling
- Registration prompt is localStorage-based (clears per browser)
- System messages use "WIXOSS" as the username
- Battle damage is randomized but capped to prevent instant KOs
- Last opponent avoidance prevents immediate rematches
- Separate database allows easy archival/removal

## Architecture Highlights

- **Single-file backend**: All logic in one place for easy review/modification
- **Singleton pattern**: Game state managed in-memory, synced to DB
- **Event-driven**: Real-time updates via Socket.IO
- **Declarative UI**: Svelte components for reactive rendering
- **Type-safe**: TypeScript throughout with shared type definitions
- **Modular**: Can be removed without affecting main app functionality
