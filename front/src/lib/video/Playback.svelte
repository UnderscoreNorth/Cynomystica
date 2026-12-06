<script lang="ts">
	import { playVod } from '$lib/stores/video';
	import { userSettings } from '$lib/stores/userSettings';
	import { onMount } from 'svelte';

	onMount(() => {
		playVod.subscribe((v) => {
			const vidEl = document.querySelector('#vid_playback') as HTMLVideoElement;
			if (v !== null && vidEl !== null) {
				const octopus = new window.SubtitlesOctopus({
					video: vidEl,
					subUrl: 'https://witcheffect.com/files/logs/subs/2026/12/' + v.title + '.ass',

					workerUrl: '/subtitles-octopus-worker.js',
					legacyWorkerUrl: '/subtitles-octopus-worker-legacy.js',

					fonts: ['/fonts/Arial.ttf'],

					onReady: () => {
						console.log('ASS subtitles loaded!');
					},

					onError: (error) => {
						console.error('Subtitle error:', error);
					}
				});
			}
		});
	});
</script>

<div id="playbackContainer">
	<!-- svelte-ignore a11y-media-has-caption -->
	<video
		bind:volume={$userSettings.videoVolume}
		bind:muted={$userSettings.muted}
		preload="auto"
		data-setup={`{}`}
		autoplay
		controls
		src={$playVod?.url}
		id="vid_playback"
	>
	</video>
	<button
		on:click={() => {
			$playVod = null;
		}}>Close playback</button
	>
</div>

<style>
	#playbackContainer {
		position: relative;
		height: 100%;
		z-index: 3;
		background: black;
	}
	video {
		height: 100%;
		width: 100%;
	}
	button {
		position: absolute;
		top: 2rem;
		right: 2rem;
		opacity: 0;
		display: flex;
		flex-direction: column;
		z-index: 4;
	}
	:global(*:has(#vid_playback):hover > button) {
		opacity: 0.75;
	}
</style>
