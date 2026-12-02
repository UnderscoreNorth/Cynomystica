<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { user } from '$lib/stores/user';
	import Modal from '$lib/ui/modal.svelte';
	import WixossRegister from './WixossRegister.svelte';
	import type { GameState } from './types';
	import { io } from '$lib/realtime';

	let showPrompt = true;
	let gameState: GameState | null = null;
	let hasRegistered = false;

	// Check localStorage if user has dismissed the prompt
	onMount(() => {
		io.on('wixoss-state', (data) => {
			gameState = data.state;
			hasRegistered = data.players.some((p: any) => p.username === $user.username);
			console.log(gameState);
			// Show prompt if:
			// 1. User is logged in (accessLevel >= 1)
			// 2. Registration is open
			// 3. User hasn't registered yet
			// 4. User hasn't dismissed the prompt
			// 5. Game hasn't started
			showPrompt =
				$user.accessLevel >= 1 &&
				gameState?.registrationOpen &&
				!gameState?.gameStarted &&
				!hasRegistered &&
				!dismissed;
		});
	});

	onDestroy(() => {
		io.off('wixoss-state');
	});

	function closePrompt() {
		showPrompt = false;
	}

	function dismissPrompt() {
		showPrompt = false;
	}
</script>

{#if showPrompt}
	<Modal closeModal={dismissPrompt} title="WIXOSS Battle Tournament" width="500px">
		<div class="prompt-content">
			<WixossRegister username={$user.username} closeModal={closePrompt} />
		</div>
	</Modal>
{/if}

<style>
	.prompt-content {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.dismiss-btn {
		padding: 0.5rem 1rem;
		border: 1px solid var(--color-line, #e4e1da);
		border-radius: 8px;
		background: transparent;
		color: var(--color-fg-muted, #6f6b64);
		font-size: 0.9rem;
		cursor: pointer;
	}

	.dismiss-btn:hover {
		background: var(--color-bg-2, #f6f5f2);
	}
</style>
