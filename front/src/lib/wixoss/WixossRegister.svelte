<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import type { GameState } from './types';
	import { io } from '$lib/realtime';
	import { user } from '$lib/stores/user';

	let wish = '';
	let gameState: GameState | null = null;
	let hasRegistered = false;
	user.subscribe((u) => {
		io.emit('wixoss-get-state');

		io.on('wixoss-state', (data) => {
			console.log(data, $user.username);
			gameState = data.state;
			hasRegistered = data.players.some((p: any) => p.username === $user.username);
			console.log(
				hasRegistered,
				data.players.some((p: any) => p.username === u.username)
			);
		});
	});

	onDestroy(() => {
		io.off('wixoss-state');
	});

	function handleSubmit() {
		if (!wish.trim() || wish.length > 500) {
			return;
		}

		io.emit('wixoss-register', { wish: wish.trim() });
		hasRegistered = true;
	}
</script>

<div class="register-container">
	{#if !$user.username}
		<span></span>
	{:else if hasRegistered}
		<span></span>
	{:else if !gameState?.registrationOpen}
		<span></span>
	{:else if gameState?.gameStarted}
		<span></span>
	{:else}
		<div class="register-form">
			<label for="wish"
				>What do you wish for? <div class="char-count">{wish.length}/500</div></label
			>

			<textarea id="wish" bind:value={wish} placeholder="I wish for..." maxlength="500" rows="4" />

			<button on:click={handleSubmit} disabled={!wish.trim() || wish.length > 500}>
				Submit Wish
			</button>
		</div>
	{/if}
</div>

<style>
	.register-form {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 1rem;
	}

	label {
		font-weight: 600;
		margin-bottom: -0.5rem;
	}

	textarea {
		padding: 0.75rem;
		border: 1px solid var(--color-line, #e4e1da);
		border-radius: 8px;
		font-family: inherit;
		font-size: 1rem;
		resize: vertical;
		background: var(--color-bg-1, #ffffff);
		color: var(--color-fg-1, #1c1b19);
	}

	.char-count {
		text-align: right;
		font-size: 0.8rem;
		color: var(--color-fg-muted, #6f6b64);
		margin-top: -0.5rem;
	}

	button {
		padding: 0.4rem;
		border: none;
		background: var(--color-accent, #2f5bd3);
		color: white;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
	}

	button:hover {
		opacity: 0.9;
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.error {
		color: var(--color-loss, #c2402e);
		font-weight: 600;
	}

	.success {
		color: var(--color-win, #1f8a4c);
		font-weight: 600;
	}

	@media (max-width: 600px) {
		.register-container {
			min-width: 0;
		}
	}
</style>
