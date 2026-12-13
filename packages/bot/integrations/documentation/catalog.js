/**
 * Documentation discovery.
 *
 * Pure keyword search over a curated manifest of pages that exist in
 * `web/apps/docs`. No external AI provider, no scraped index: the manifest is
 * reviewed with the docs tree, so a result always points at a real page.
 */

import {
	DOC_TOPICS,
	findTopic,
	GETTING_STARTED_ORDER,
	topicUrl,
} from "../../config/docs.js";

function score(topic, terms) {
	let value = 0;
	const key = topic.key.toLowerCase();
	const title = topic.title.toLowerCase();
	const summary = topic.summary.toLowerCase();
	const keywords = topic.keywords.map((keyword) => keyword.toLowerCase());

	for (const term of terms) {
		if (key === term) value += 10;
		else if (key.includes(term)) value += 6;
		if (title === term) value += 6;
		else if (title.includes(term)) value += 4;
		if (summary.includes(term)) value += 2;
		if (keywords.includes(term)) value += 5;
		else if (keywords.some((keyword) => keyword.includes(term))) value += 3;
	}

	return value;
}

export function createDocumentationService({ docsUrl, limit = 5 } = {}) {
	function search(query) {
		const terms = String(query ?? "")
			.toLowerCase()
			.split(/[^a-z0-9+#-]+/)
			.filter((term) => term.length >= 2)
			.slice(0, 8);

		if (terms.length === 0) return [];

		return DOC_TOPICS.map((topic) => ({ topic, score: score(topic, terms) }))
			.filter((entry) => entry.score > 0)
			.sort(
				(left, right) =>
					right.score - left.score ||
					left.topic.key.localeCompare(right.topic.key),
			)
			.slice(0, limit)
			.map(({ topic, score: value }) => ({
				key: topic.key,
				title: topic.title,
				summary: topic.summary,
				url: topicUrl(docsUrl, topic),
				level: topic.level,
				score: value,
			}));
	}

	function topic(key) {
		const entry = findTopic(key);
		if (!entry) return null;
		return {
			key: entry.key,
			title: entry.title,
			summary: entry.summary,
			level: entry.level,
			url: topicUrl(docsUrl, entry),
		};
	}

	function gettingStarted() {
		return GETTING_STARTED_ORDER.map((key) => topic(key)).filter(Boolean);
	}

	function keys() {
		return DOC_TOPICS.map((entry) => ({ key: entry.key, title: entry.title }));
	}

	return {
		search,
		topic,
		gettingStarted,
		keys,
		urlFor: (entry) => topicUrl(docsUrl, entry),
	};
}
