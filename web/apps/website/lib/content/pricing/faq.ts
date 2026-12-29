import type { PricingFaqItem } from "./types";

export const pricingFaqs: readonly PricingFaqItem[] = [
	{
		question: "Is Notploy free to use?",
		answer:
			"The open-source Notploy platform is free to self-host under the Apache-2.0 licence. Notploy Cloud is a separate managed service. Its pricing and availability are published once they are confirmed.",
	},
	{
		question: "What is included in Notploy Self-Hosted?",
		answer:
			"Self-Hosted includes the open-source platform: application deployment, Docker and Docker Compose management, database deployment, remote server management, domains, TLS certificates, monitoring, logs and backup configuration.",
	},
	{
		question: "What is the difference between Self-Hosted and Cloud?",
		answer:
			"Self-Hosted runs on infrastructure that you install and manage. Cloud is a hosted Notploy control plane operated by Sky Genesis Enterprise. With Cloud, application workloads can stay on infrastructure that you provide.",
	},
	{
		question: "Does Notploy Cloud include application hosting?",
		answer:
			"No. Notploy Cloud manages the Notploy control plane. Application servers and infrastructure resources are provided separately unless a written agreement states otherwise.",
	},
	{
		question: "Do I need my own server?",
		answer:
			"Yes. Notploy deploys applications to Docker servers that you connect. You keep control of the servers and the application data on them.",
	},
	{
		question: "Can I connect a server from any hosting provider?",
		answer:
			"You can connect a Docker server that you control and that meets the documented requirements. The server can come from the hosting provider of your choice.",
	},
	{
		question: "Can I switch between Self-Hosted and Cloud?",
		answer:
			"Both models use the same platform. Contact us to discuss a migration. Scope, data transfer and any downtime are agreed in writing before the change.",
	},
	{
		question: "Can I use my own domain name?",
		answer:
			"Yes. You can connect a custom domain name to your applications and configure TLS certificates for HTTPS.",
	},
	{
		question: "Are TLS certificates included?",
		answer:
			"Yes. Notploy supports automatic TLS certificate configuration for connected domains.",
	},
	{
		question: "Does Notploy provide free subdomains?",
		answer:
			"Free .notploy.app subdomains are planned. The service is not publicly available yet. Details will be published when it launches.",
	},
	{
		question: "How are infrastructure resources billed?",
		answer:
			"In Self-Hosted, Notploy does not bill infrastructure. You pay your infrastructure provider directly. For Cloud, the subscription covers the managed control plane. Infrastructure resources are billed separately unless a written agreement states otherwise.",
	},
	{
		question: "How does annual billing work?",
		answer:
			"Annual billing is offered only when an approved annual price is published. When available, the selector shows the full annual payment and the effective monthly equivalent. The annual amount is charged once for the full year.",
	},
	{
		question: "Can I cancel my subscription?",
		answer:
			"Cancellation terms are not published yet. Any conditions will be stated before a paid subscription can be purchased.",
	},
	{
		question: "What support is available?",
		answer:
			"Self-Hosted includes community support through GitHub and Discord. Enterprise support is defined in a written agreement. Cloud support terms will be published with Cloud pricing.",
	},
	{
		question: "How can I request an Enterprise deployment?",
		answer:
			"Use the contact sales page to describe your requirements. Enterprise engagements cover deployment assistance, integration and support by agreement.",
	},
];
