import { describe, expect, it } from "vitest";
import {
	formatMoneyMinor,
	getAnnualDiscountPercent,
	getYearlyMonthlyEquivalentMinor,
} from "@/lib/domain/pricing";
import { isAvailableInternalPath, isExternalUrl } from "@/lib/navigation/resolve";
import { productionPricingConfig, getVisiblePlans, showsBillingSelector } from "./index";
import { previewPricingConfig } from "./preview";

describe("pricing production configuration", () => {
	it("publishes Self-Hosted as free and hides proposed Cloud prices", () => {
		const selfHosted = productionPricingConfig.plans.find(
			(plan) => plan.id === "self-hosted",
		);
		const cloud = productionPricingConfig.plans.find(
			(plan) => plan.id === "cloud",
		);
		expect(selfHosted?.pricing.model).toBe("free");
		expect(selfHosted?.pricing.monthlyMinor).toBe(0);
		expect(cloud?.pricing.monthlyMinor).toBeNull();
		expect(cloud?.pricing.yearlyMinor).toBeNull();
		expect(cloud?.publicationApproved).toBe(false);
		expect(cloud?.availability).toBe("planned");
	});

	it("does not expose proposed amounts in production data", () => {
		const serialized = JSON.stringify(productionPricingConfig);
		expect(serialized).not.toContain("8640");
		expect(serialized).not.toContain("\"monthlyMinor\":900");
		expect(showsBillingSelector(productionPricingConfig.plans)).toBe(false);
	});

	it("keeps unavailable optional sections hidden in production", () => {
		expect(productionPricingConfig.addons).toHaveLength(0);
		expect(productionPricingConfig.programs).toHaveLength(0);
		expect(productionPricingConfig.freeSubdomains.availability).toBe("hidden");
	});
});

describe("pricing preview configuration", () => {
	it("contains proposed monthly and yearly Cloud prices", () => {
		const cloud = previewPricingConfig.plans.find((plan) => plan.id === "cloud");
		expect(cloud?.pricing.monthlyMinor).toBe(900);
		expect(cloud?.pricing.yearlyMinor).toBe(8640);
		expect(cloud?.recommended).toBe(true);
		expect(showsBillingSelector(previewPricingConfig.plans)).toBe(true);
	});

	it("uses the proposed balance for Self-Hosted and Enterprise", () => {
		expect(previewPricingConfig.plans).toHaveLength(3);
		expect(previewPricingConfig.plans[0].pricing.monthlyMinor).toBe(0);
		expect(previewPricingConfig.plans[2].pricing.model).toBe("custom");
	});

	it("keeps all plans available to visibility filtering", () => {
		expect(getVisiblePlans(previewPricingConfig.plans)).toHaveLength(3);
		const hidden = previewPricingConfig.plans.map((plan, index) =>
			index === 1 ? { ...plan, availability: "hidden" as const } : plan,
		);
		expect(getVisiblePlans(hidden)).toHaveLength(2);
	});
});

describe("commercial pricing calculations", () => {
	it("formats integer minor units with Intl", () => {
		expect(formatMoneyMinor(0)).toContain("0.00");
		expect(formatMoneyMinor(900)).toContain("9.00");
		expect(formatMoneyMinor(8640)).toContain("86.40");
	});

	it("calculates the annual monthly equivalent without float drift", () => {
		expect(getYearlyMonthlyEquivalentMinor(8640)).toBe(720);
		expect(getYearlyMonthlyEquivalentMinor(1000)).toBe(83);
		expect(getYearlyMonthlyEquivalentMinor(null)).toBeNull();
	});

	it("calculates the discount from configured prices", () => {
		expect(getAnnualDiscountPercent(900, 8640)).toBe(20);
		expect(getAnnualDiscountPercent(1000, 9000)).toBe(25);
		expect(getAnnualDiscountPercent(0, 8640)).toBeNull();
		expect(getAnnualDiscountPercent(900, null)).toBeNull();
	});

	it("rejects fractional minor units", () => {
		expect(() => formatMoneyMinor(9.5)).toThrow(/integer minor units/);
	});
});

describe("pricing configuration integrity", () => {
	it("provides availability for every plan on every feature", () => {
		for (const category of productionPricingConfig.features) {
			expect(category.features.length).toBeGreaterThan(0);
			for (const feature of category.features) {
				expect(feature.label.length).toBeGreaterThan(0);
				for (const planId of ["self-hosted", "cloud", "enterprise"] as const) {
					expect(feature.availability[planId]).toBeTruthy();
				}
			}
		}
	});

	it("uses working CTA destinations", () => {
		for (const config of [productionPricingConfig, previewPricingConfig]) {
			for (const plan of config.plans) {
				const actions = [plan.primaryAction, plan.secondaryAction].filter(
					(action): action is NonNullable<typeof action> => Boolean(action),
				);
				for (const action of actions) {
					if (action.href.startsWith("#")) {
						expect(action.href.length).toBeGreaterThan(1);
						continue;
					}
					expect(
						isExternalUrl(action.href) || isAvailableInternalPath(action.href),
					).toBe(true);
				}
			}
		}
	});

	it("publishes pricing-specific FAQ entries", () => {
		expect(productionPricingConfig.faqs.length).toBeGreaterThan(5);
		for (const faq of productionPricingConfig.faqs) {
			expect(faq.question.length).toBeGreaterThan(0);
			expect(faq.answer.length).toBeGreaterThan(0);
		}
		expect(productionPricingConfig.faqs.some((faq) => /free subdomains/i.test(faq.question))).toBe(true);
	});
});

