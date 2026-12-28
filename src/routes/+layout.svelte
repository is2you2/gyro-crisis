<script lang="ts">
	import { asset } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" sizes="16x16 32x32 48x48" href={asset('favicon.ico')} />
	<link rel="icon" type="image/svg+xml" sizes="any" href={asset('favicon.svg')} />
	<link rel="apple-touch-icon" sizes="180x180" href={asset('apple-touch-icon.png')} />
</svelte:head>

{@render children()}
