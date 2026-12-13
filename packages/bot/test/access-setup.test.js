import assert from "node:assert/strict";
import { test } from "node:test";

import { ChannelType } from "discord.js";
import { createComponentRegistry } from "@notploy/discord-framework";
import { ACCESS_VERIFY_CUSTOM_ID, buildAccessPanel } from "../access-panel.js";
import setupAccess from "../commands/setup-access.js";
import { registerComponents } from "../components.js";

const GUILD_ID = "10000000000000001";
const ROLE_ID = "1373672859876065420";
const CHANNEL_ID = "1373618872514773092";
const MESSAGE_ID = "10000000000000004";

test("verification panel contains the supplied rules and an access button", () => {
  const panel = buildAccessPanel();
  const embeds = panel.embeds.map((embed) => embed.toJSON());
  const button = panel.components[0].toJSON().components[0];

  assert.equal(embeds.length, 2);
  assert.equal(embeds[0].title, "Accueil et vérification • Sky Genesis Enterprise™");
  assert.match(embeds[1].description, /\*\*10\.\*\*/);
  assert.match(embeds[1].fields.map((field) => field.name).join(" "), /Engagement de vérification/);
  assert.equal(button.label, "Vérifier mon accès");
  assert.equal(button.custom_id, ACCESS_VERIFY_CUSTOM_ID);
});

test("/setup-access posts in #rules and persists IDs idempotently without changing channel permissions", async () => {
  const role = { id: ROLE_ID, name: "verified", managed: false, editable: true };
  let message = null;
  let savedSettings = {
    verifiedRoleId: null,
    verificationChannelId: null,
    verificationMessageId: null,
  };
  let messageSends = 0;
  let messageEdits = 0;
  const channel = {
    id: CHANNEL_ID,
    name: "rules",
    type: ChannelType.GuildText,
    toString: () => `<#${CHANNEL_ID}>`,
    permissionsFor: () => ({ has: () => true }),
    messages: {
      fetch: async (id) => {
        if (message?.id === id) return message;
        throw { code: 10008 };
      },
    },
    send: async (payload) => {
      messageSends += 1;
      assert.equal(payload.embeds.length, 2);
      message = {
        id: MESSAGE_ID,
        edit: async () => {
          messageEdits += 1;
          return message;
        },
      };
      return message;
    },
  };

  const guild = {
    roles: {
      cache: {
        get: (id) => (role.id === id ? role : undefined),
      },
    },
    channels: {
      cache: {
        get: (id) => (channel.id === id ? channel : undefined),
      },
    },
    members: {
      me: {
        id: "10000000000000005",
      },
    },
  };
  const interaction = {
    guild,
    guildId: GUILD_ID,
    user: { id: "10000000000000006" },
    inCachedGuild: () => true,
    deferReply: async () => {},
    editReply: async (payload) => payload,
  };
  const services = {
    settings: {
      getAll: () => savedSettings,
      update: (_guildId, patch) => {
        savedSettings = { ...savedSettings, ...patch };
      },
    },
  };

  await setupAccess.execute(interaction, { services });
  await setupAccess.execute(interaction, { services });

  assert.equal(messageSends, 1);
  assert.equal(messageEdits, 1);
  assert.deepEqual(savedSettings, {
    verifiedRoleId: ROLE_ID,
    verificationChannelId: CHANNEL_ID,
    verificationMessageId: MESSAGE_ID,
  });
});

test("verification button assigns the configured role and refuses use outside its channel", async () => {
  const role = { id: ROLE_ID, managed: false, editable: true };
  const assignedRoles = [];
  const replies = [];
  const settings = {
    verifiedRoleId: ROLE_ID,
    verificationChannelId: CHANNEL_ID,
  };
  const components = createComponentRegistry({ bot: "console" });
  registerComponents({
    components,
    services: {
      settings: { getAll: () => settings },
      status: { render: () => null },
      metrics: { observe: () => {} },
    },
  });

  const handler = components.get("button", "access");
  const interaction = {
    channelId: CHANNEL_ID,
    guildId: GUILD_ID,
    guild: {
      roles: { cache: new Map([[ROLE_ID, role]]) },
      members: {
        me: {
          permissions: { has: () => true },
        },
      },
    },
    member: {
      roles: {
        cache: { has: () => false },
        add: async (target) => assignedRoles.push(target),
      },
    },
    inCachedGuild: () => true,
    reply: async (payload) => replies.push(payload),
  };

  await handler(interaction, { id: { action: "verify" } });
  assert.deepEqual(assignedRoles, [role]);
  assert.match(replies[0].content, /Vérification validée/);

  replies.length = 0;
  interaction.channelId = "10000000000000007";
  await handler(interaction, { id: { action: "verify" } });

  assert.equal(assignedRoles.length, 1);
  assert.match(replies[0].content, /panneau n’est plus configuré/);
});
