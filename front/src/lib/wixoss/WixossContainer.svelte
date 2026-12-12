<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { io } from '$lib/realtime';
	import { user } from '$lib/stores/user';
	import type { GameState, Player, Battle } from './types';

	let gameData: {
		state: GameState;
		players: Player[];
		activeBattles: Battle[];
		waiting: string[];
		stats: {
			totalPlayers: number;
			alivePlayers: number;
			activeBattles: number;
			waitingPlayers: number;
		};
	} | null = null;

	let sortKey: 'name' | 'wish' | 'wins' | 'losses' | 'lastOpponent' | 'status' = 'status';
	let sortDir = 1;

	$: state = gameData?.state;
	$: players = gameData?.players || [];
	$: activeBattles = gameData?.activeBattles || [];
	$: waiting = gameData?.waiting || [];
	$: stats = gameData?.stats;
	$: fallen = players.filter((p) => p.losses >= 3);

	onMount(() => {
		io.emit('wixoss-get-state');

		io.on('wixoss-state', (data) => {
			gameData = data;
		});
	});

	onDestroy(() => {
		io.off('wixoss-state');
	});

	function getPlayerStatus(player: Player): 'fighting' | 'alive' | 'out' {
		if (player.losses >= 3) return 'out';
		const inBattle = activeBattles.some((b) => b.players.some((p) => p.name === player.username));
		return inBattle ? 'fighting' : 'alive';
	}

	function getOpponent(player: Player): string {
		const battle = activeBattles.find((b) => b.players.some((p) => p.name === player.username));
		return battle?.players.find((p) => p.name !== player.username)?.name || '';
	}

	function sortPlayers() {
		return [...players].sort((a, b) => {
			let x: any = a[sortKey];
			let y: any = b[sortKey];

			if (sortKey === 'status') {
				const statusRank = { fighting: 0, alive: 1, out: 2 };
				x = statusRank[getPlayerStatus(a)];
				y = statusRank[getPlayerStatus(b)];
			}

			if (x < y) return -sortDir;
			if (x > y) return sortDir;
			return b.wins - a.wins || a.username.localeCompare(b.username);
		});
	}

	function handleSort(key: typeof sortKey) {
		sortDir = sortKey === key ? -sortDir : key === 'wins' ? -1 : 1;
		sortKey = key;
	}

	function pips(lives: number) {
		return Array.from({ length: 7 }, (_, i) => i < lives);
	}

	// Admin functions
	function adminTick() {
		io.emit('wixoss-admin-tick');
	}

	function adminStart() {
		io.emit('wixoss-admin-start');
	}
</script>

{#if !gameData}
	<div class="loading">Loading WIXOSS tournament data...</div>
{:else}
	<div class="wixoss-container">
		<header class="wixoss-header">
			<h1>WIXOSS Battle Tournament</h1>
			<div class="stats">
				<span>Day <b>{state?.currentDay || 0}</b></span>
				<span>Active battles <b>{stats?.activeBattles || 0}</b></span>
				<span>Waiting <b>{stats?.waitingPlayers || 0}</b></span>
				<span>Players alive <b>{stats?.alivePlayers || 0}</b></span>
			</div>
			{#if $user.accessLevel >= 5}
				<div class="admin">
					<button on:click={adminTick} disabled={!state?.gameStarted || !!state?.champion}>
						Trigger tick
					</button>
				</div>
			{/if}
		</header>

		<main class="wixoss-main">
			<section class="battles-section">
				<h2>
					<span>Battles · Day {state?.currentDay || 0}</span>
					<span>{activeBattles.length} active</span>
				</h2>

				{#if state?.champion}
					<div class="banner champ">
						🏆 {state.champion} wins on day {state.championDay}! Their wish has been granted!
					</div>
				{:else if !state?.gameStarted && state?.registrationOpen}
					<div class="banner">
						🎴 WIXOSS registration is open! Registered players will battle for their wish starting
						Dec 3rd at 9PM EST.
					</div>
				{:else if !state?.gameStarted}
					<div class="banner">Registration closed. Game starts Dec 3rd at 9PM EST.</div>
				{:else if waiting.length > 0}
					<div class="banner">
						Waiting for opponent: {waiting.join(', ')}
					</div>
				{/if}

				<div class="battles">
					{#each activeBattles as battle (battle.id)}
						<div class="battle">
							{#each battle.players.sort((a, b) => a.name.localeCompare(b.name)) as player}
								<div class="fighter">
									<span class="n">{player.name}</span>
									<div class="pips">
										{#each pips(player.lives) as on}
											<span class="pip" class:on />
										{/each}
									</div>
								</div>
							{/each}
							<div class="meta">
								<span>Since day {battle.startDay}</span>
								<span>{battle.ticks}d</span>
							</div>
						</div>
					{/each}

					{#if activeBattles.length === 0 && state?.gameStarted && !state?.champion}
						<div class="empty">No active battles. Waiting for next round...</div>
					{:else if activeBattles.length === 0 && !state?.gameStarted}
						<div class="empty">Game has not started yet.</div>
					{/if}
				</div>
			</section>

			<section class="players-section">
				<h2>
					<span>Players</span>
					<span
						>{stats?.alivePlayers || 0} alive · {(stats?.totalPlayers || 0) -
							(stats?.alivePlayers || 0)} out</span
					>
				</h2>

				{#if players.length > 0}
					<table>
						<thead>
							<tr>
								<th on:click={() => handleSort('name')}>Name</th>
								<th class="num" on:click={() => handleSort('wins')}>W</th>
								<th class="num" on:click={() => handleSort('losses')}>L</th>
								<th on:click={() => handleSort('lastOpponent')}>Last opponent</th>
								<th on:click={() => handleSort('status')}>Status</th>
							</tr>
						</thead>
						<tbody>
							{#each sortPlayers() as player (player.username)}
								{@const status = getPlayerStatus(player)}
								{@const opponent = getOpponent(player)}
								<tr class:out={status === 'out'}>
									<td>{player.username}{state?.champion === player.username ? ' 🏆' : ''}</td>
									<td class="num w">{player.wins}</td>
									<td class="num l">{player.losses}</td>
									<td class="muted">{player.lastOpponent || ''}</td>
									<td>
										<span class="tag {status}">
											{#if status === 'fighting'}
												vs {opponent}
											{:else if status === 'alive'}
												Waiting
											{:else}
												Eliminated
											{/if}
										</span>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<div class="empty">No players registered yet.</div>
				{/if}
			</section>

			{#if fallen.length > 0}
				<section class="reversed-section">
					<h2>
						<span>Reversed wishes</span>
						<span>{fallen.length} fallen</span>
					</h2>
					<div class="reversed">
						{#each fallen as p (p.username)}
							<div class="rev">
								<div class="rev-name">
									<b>{p.username}</b>
									{#if p.lastOpponent}<span class="muted">defeated by {p.lastOpponent}</span>{/if}
								</div>
								<div class="rev-wish">
									<span class="label">Wished</span>
									<span>"{p.wish}"</span>
								</div>
								<div class="rev-wish reversed-text">
									<span class="label">Reversed</span>
									{#if p.reversed_wish}
										<span>"{p.reversed_wish}"</span>
									{:else}
										<span class="muted">Awaiting judgement...</span>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</section>
			{/if}
		</main>
	</div>
{/if}

<style>
	.wixoss-container {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	.loading,
	.empty {
		color: var(--color-fg-muted, #6f6b64);
		padding: 2rem;
		text-align: center;
	}

	.wixoss-header {
		padding: 1rem;
		border-bottom: 1px solid var(--color-line, #e4e1da);
		background: var(--color-bg-2, #f6f5f2);
	}

	h1 {
		font-size: 1.2rem;
		margin: 0 0 0.5rem;
		letter-spacing: -0.01em;
	}

	.stats {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		color: var(--color-fg-muted, #6f6b64);
		font-size: 0.9rem;
	}

	.stats b {
		color: var(--color-fg-1, #1c1b19);
		font-variant-numeric: tabular-nums;
	}

	.admin {
		margin-top: 0.75rem;
	}

	.wixoss-main {
		display: grid;
		grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
		gap: 1rem;
		padding: 1rem;
		overflow: auto;
	}

	@media (max-width: 860px) {
		.wixoss-main {
			grid-template-columns: 1fr;
		}
	}

	section {
		background: var(--color-bg-1, #ffffff);
		border: 1px solid var(--color-line, #e4e1da);
		border-radius: 12px;
		padding: 1rem;
		min-width: 0;
		overflow: auto;
	}

	h2 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--color-fg-muted, #6f6b64);
		margin: 0 0 0.75rem;
		display: flex;
		justify-content: space-between;
	}

	.banner {
		padding: 0.75rem 1rem;
		border-radius: 8px;
		background: color-mix(in srgb, var(--color-accent, #2f5bd3) 12%, transparent);
		margin-bottom: 0.75rem;
	}

	.banner.champ {
		background: color-mix(in srgb, var(--color-win, #1f8a4c) 16%, transparent);
		font-weight: 600;
	}

	.battles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
		gap: 0.75rem;
	}

	.battle {
		border: 1px solid var(--color-line, #e4e1da);
		border-radius: 10px;
		padding: 0.75rem;
	}

	.fighter {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.25rem 0;
	}

	.fighter .n {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.pips {
		display: flex;
		gap: 3px;
		flex: none;
	}

	.pip {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--color-pip-off, #e4e1da);
	}

	.pip.on {
		background: var(--color-accent, #2f5bd3);
	}

	.meta {
		font-size: 0.75rem;
		color: var(--color-fg-muted, #6f6b64);
		margin-top: 0.5rem;
		display: flex;
		justify-content: space-between;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	th,
	td {
		text-align: left;
		padding: 0.5rem;
		border-bottom: 1px solid var(--color-line, #e4e1da);
	}

	th {
		font-size: 0.75rem;
		color: var(--color-fg-muted, #6f6b64);
		font-weight: 600;
		cursor: pointer;
		user-select: none;
	}

	td.num,
	th.num {
		text-align: right;
	}

	td.wish {
		color: var(--color-fg-muted, #6f6b64);
		max-width: 220px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	tr.out td {
		opacity: 0.45;
	}

	.tag {
		font-size: 0.7rem;
		padding: 0.1rem 0.5rem;
		border-radius: 99px;
	}

	.tag.alive {
		background: color-mix(in srgb, var(--color-win, #1f8a4c) 16%, transparent);
		color: var(--color-win, #1f8a4c);
	}

	.tag.fighting {
		background: color-mix(in srgb, var(--color-accent, #2f5bd3) 16%, transparent);
		color: var(--color-accent, #2f5bd3);
	}

	.tag.out {
		background: color-mix(in srgb, var(--color-loss, #c2402e) 14%, transparent);
		color: var(--color-loss, #c2402e);
	}

	.reversed-section {
		grid-column: 1 / -1;
	}

	.reversed {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 0.75rem;
	}

	.rev {
		border: 1px solid var(--color-line, #e4e1da);
		border-radius: 10px;
		padding: 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		word-break: break-word;
	}

	.rev-name {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.rev-wish {
		display: flex;
		flex-direction: column;
	}

	.rev-wish .label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--color-fg-muted, #6f6b64);
	}

	.reversed-text > span:not(.label):not(.muted) {
		color: var(--color-loss, #c2402e);
	}

	.muted {
		color: var(--color-fg-muted, #6f6b64);
		font-size: 0.85rem;
	}

	td.muted {
		color: var(--color-fg-muted, #6f6b64);
		white-space: nowrap;
	}

	.w {
		color: var(--color-win, #1f8a4c);
	}
	.l {
		color: var(--color-loss, #c2402e);
	}
</style>
