<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { user } from '$lib/stores/user';
	import Modal from '$lib/ui/modal.svelte';
	import { io } from '$lib/realtime';
	import type { ReversalPrompt } from './types';

	let prompts: ReversalPrompt[] = [];
	let drafts: Record<string, string> = {};
	let submitting: Record<string, boolean> = {};
	let open = true;
	let lastUsername = '';

	const onPrompts = (data: ReversalPrompt[]) => {
		const before = new Set(prompts.map((p) => p.loser));
		prompts = Array.isArray(data) ? data : [];
		// Re-open when a new prompt arrives
		if (prompts.some((p) => !before.has(p.loser))) open = true;
		const live = new Set(prompts.map((p) => p.loser));
		for (const k of Object.keys(submitting)) if (!live.has(k)) delete submitting[k];
		submitting = submitting;
	};

	const unsubscribe = user.subscribe((u) => {
		if (u?.username && u.username !== lastUsername && u.accessLevel >= 1) {
			io.emit('wixoss-get-prompts');
		}
		if (!u?.username || u.accessLevel < 1) prompts = [];
		lastUsername = u?.username ?? '';
	});

	onMount(() => {
		io.on('wixoss-reverse-prompts', onPrompts);
	});

	onDestroy(() => {
		io.off('wixoss-reverse-prompts', onPrompts);
		unsubscribe();
	});

	function submit(loser: string) {
		const text = (drafts[loser] ?? '').trim();
		if (!text || text.length > 500) return;
		submitting[loser] = true;
		io.emit('wixoss-reverse-wish', { loser, reversedWish: text });
		// Allow retry if the server never responds with an updated list
		setTimeout(() => {
			if (submitting[loser]) {
				submitting[loser] = false;
				submitting = submitting;
			}
		}, 5000);
	}
</script>

{#if prompts.length > 0}
	{#if open}
		<Modal
			closeModal={() => (open = false)}
			title={prompts.length > 1 ? `Reverse ${prompts.length} wishes` : 'Reverse their wish'}
			width="560px"
			zIndex={5}
		>
			<div class="prompts">
				{#each prompts as p (p.loser)}
					<div class="prompt">
						<p class="who">
							{#if p.asAdmin}
								<b>{p.loser}</b> was eliminated by <b>{p.winner}</b>, who is offline. Decide their fate.
							{:else}
								You eliminated <b>{p.loser}</b>! Decide how their wish is reversed.
							{/if}
						</p>
						<blockquote>"{p.wish}"</blockquote>
						<label for={`rev-${p.loser}`}>
							How does this wish get reversed?
							<span class="count">{(drafts[p.loser] ?? '').length}/500</span>
						</label>
						<textarea
							id={`rev-${p.loser}`}
							bind:value={drafts[p.loser]}
							maxlength="500"
							rows="3"
							placeholder="Instead..."
						/>
						<button
							on:click={() => submit(p.loser)}
							disabled={submitting[p.loser] || !(drafts[p.loser] ?? '').trim()}
						>
							{submitting[p.loser] ? 'Submitting...' : 'Reverse wish'}
						</button>
					</div>
				{/each}
			</div>
		</Modal>
	{:else}
		<button class="reopen" on:click={() => (open = true)}>
			🎴 {prompts.length} wish{prompts.length > 1 ? 'es' : ''} to reverse
		</button>
	{/if}
{/if}

<style>
	.prompts {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 0.5rem 0;
	}

	.prompt {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-bottom: 1rem;
		border-bottom: 1px solid var(--color-line, #e4e1da);
	}

	.prompt:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	.who {
		margin: 0;
	}

	blockquote {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid var(--color-accent, #2f5bd3);
		font-style: italic;
		word-break: break-word;
	}

	label {
		font-weight: 600;
		display: flex;
		justify-content: space-between;
	}

	.count {
		font-weight: normal;
		font-size: 0.8rem;
		opacity: 0.7;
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

	button {
		padding: 0.4rem;
		border: none;
		background: var(--color-accent, #2f5bd3);
		color: white;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.reopen {
		position: fixed;
		bottom: 1rem;
		left: 50%;
		transform: translateX(-50%);
		z-index: 5;
		border-radius: 99px;
		padding: 0.5rem 1rem;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
	}
</style>
