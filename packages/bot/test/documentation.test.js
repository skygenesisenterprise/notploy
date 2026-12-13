import assert from "node:assert/strict";
import { test } from "node:test";

import { DOC_TOPICS, topicUrl } from "../config/docs.js";
import { createDocumentationService } from "../integrations/documentation/catalog.js";

const docs = createDocumentationService({
	docsUrl: "https://docs.notploy.com",
});

test("every topic maps to a reviewed documentation page", () => {
	for (const topic of DOC_TOPICS) {
		assert.match(topic.path, /^[a-z0-9()/-]+$/i, `${topic.key} path`);
		assert.equal(
			topicUrl("https://docs.notploy.com/", topic),
			`https://docs.notploy.com/docs/${topic.path}`,
		);
		assert.ok(topic.summary.length > 10);
		assert.ok(topic.keywords.length >= 3);
	}
});

test("keyword search ranks the matching topic first", () => {
	const results = docs.search("backup s3 storage");
	assert.ok(results.length > 0);
	assert.equal(results[0].key, "storage");
	assert.match(results[0].url, /^https:\/\/docs\.notploy\.com\/docs\//);
});

test("search returns nothing for unrelated input", () => {
	assert.deepEqual(docs.search("zzzzzz qqqqqq"), []);
	assert.deepEqual(docs.search("a"), []);
});

test("topic lookup is exact and case-insensitive", () => {
	assert.equal(docs.topic("TROUBLESHOOTING").key, "troubleshooting");
	assert.equal(docs.topic("does-not-exist"), null);
});

test("getting started is an ordered, complete path", () => {
	const steps = docs.gettingStarted();
	assert.equal(steps.length, 7);
	assert.equal(steps[0].key, "getting-started");
	assert.equal(steps.at(-1).key, "troubleshooting");
});

test("the autocomplete list stays inside the Discord limit", () => {
	assert.ok(docs.keys().length <= 25);
});
