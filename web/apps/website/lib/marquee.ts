export function getMarqueeDuration(contentWidth: number, speed: number): number {
	if (!Number.isFinite(contentWidth) || !Number.isFinite(speed) || speed <= 0) {
		return 30;
	}
	return Math.max(4, contentWidth / speed);
}

export function shouldAnimateMarquee({
	contentWidth,
	viewportWidth,
	autoPlay,
	reducedMotion,
	force = false,
}: {
	contentWidth: number;
	viewportWidth: number;
	autoPlay: boolean;
	reducedMotion: boolean;
	force?: boolean;
}): boolean {
	if (!autoPlay || reducedMotion) return false;
	if (contentWidth <= 0 || viewportWidth <= 0) return false;
	return force || contentWidth > viewportWidth;
}

export function getEcosystemLayout(count: number): "hidden" | "static" | "marquee" {
	if (count <= 0) return "hidden";
	if (count <= 3) return "static";
	return "marquee";
}

export function getMarqueePlayState({
	userPaused,
	hovered,
	focused,
	visible,
	documentVisible,
	autoPlay,
	reducedMotion,
}: {
	userPaused: boolean;
	hovered: boolean;
	focused: boolean;
	visible: boolean;
	documentVisible: boolean;
	autoPlay: boolean;
	reducedMotion: boolean;
}): "running" | "paused" {
	if (!autoPlay || reducedMotion) return "paused";
	if (userPaused || hovered || focused || !visible || !documentVisible) {
		return "paused";
	}
	return "running";
}
