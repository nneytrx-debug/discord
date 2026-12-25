const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');

const configPath = path.join(__dirname, 'config.json');
const examplePath = path.join(__dirname, 'config.example.json');
const config = fs.existsSync(configPath)
  ? JSON.parse(fs.readFileSync(configPath, 'utf8'))
  : JSON.parse(fs.readFileSync(examplePath, 'utf8'));
const idsPath = path.join(__dirname, 'server-ids.json');
const serverIds = fs.existsSync(idsPath) ? JSON.parse(fs.readFileSync(idsPath, 'utf8')) : null;

const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || config.botToken;
if (!BOT_TOKEN || BOT_TOKEN.includes('COLLE_TON_BOT_TOKEN')) {
  console.error('\n[ERREUR] Renseigne DISCORD_BOT_TOKEN (variable d\'environnement) ou botToken dans config.json !\n');
  process.exit(1);
}

// Lightweight HTTP healthcheck server for 24/7 cloud hosts (Render, Koyeb, Railway, Fly.io)
let activeBotTag = 'starting...';
let activeMode = 'connecting...';
if (process.env.PORT || process.env.CLOUD_MODE === '1') {
  const healthPort = Number(process.env.PORT) || 8080;
  http
    .createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'Power Service Discord Bot',
          bot: activeBotTag,
          mode: activeMode,
          uptimeSeconds: Math.floor(process.uptime())
        })
      );
    })
    .listen(healthPort, '0.0.0.0', () => {
      console.log(`[CLOUD HEALTHCHECK] Serveur HTTP actif sur le port ${healthPort} (/health)`);
    });
}

process.on('unhandledRejection', (err) => console.warn('[WARN unhandledRejection]', err && err.message ? err.message : err));
process.on('uncaughtException', (err) => console.warn('[WARN uncaughtException]', err && err.message ? err.message : err));

const INTENT_TIERS = [
  {
    name: 'COMPLET (Tickets + Bienvenue auto + Auto-Rôle + Commandes Staff)',
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent
    ],
    hasMembers: true
  },
  {
    name: 'MEMBRES + TICKETS (Tickets + Bienvenue auto + Auto-Rôle)',
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    hasMembers: true
  },
  {
    name: 'TICKETS + RÈGLEMENT (active Server Members Intent pour la carte Bienvenue bot)',
    intents: [GatewayIntentBits.Guilds],
    hasMembers: false
  }
];

function attachHandlers(c, tier) {
  c.once('clientReady', () => {
    activeBotTag = c.user.tag;
    activeMode = tier.name;
    console.log(`\n[POWER SERVICE BOT EN LIGNE] ${c.user.tag}`);
    console.log(`[MODE] ${tier.name}`);
  });

  c.on('error', (err) => console.warn('[CLIENT ERROR]', err.message));

  // Welcome card in #👋・bienvenue + Auto-role 👤 Membre
  c.on('guildMemberAdd', async (member) => {
    try {
      if (serverIds && serverIds.roles && serverIds.roles.member) {
        await member.roles.add(serverIds.roles.member, 'Auto-rôle Membre à l\'arrivée').catch(() => {});
      }
      const welcomeId = serverIds && serverIds.channels && serverIds.channels.welcome;
      const ch = welcomeId
        ? await member.guild.channels.fetch(welcomeId).catch(() => null)
        : member.guild.channels.cache.find((x) => x.name.includes('bienvenue'));

      if (ch) {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Site Officiel Power Service').setEmoji('🌐').setStyle(ButtonStyle.Link).setURL(config.websiteUrl),
          new ButtonBuilder().setLabel('Tarifs Premium').setEmoji('💎').setStyle(ButtonStyle.Link).setURL(config.pricingUrl)
        );
        const rulesMention = serverIds && serverIds.channels && serverIds.channels.rules
          ? `<#${serverIds.channels.rules}>`
          : '#📜・reglement';
        const embed = new EmbedBuilder()
          .setColor(0x38bdf8)
          .setTitle(`⚡ Bienvenue ${member.user.username} sur ${config.brandName} !`)
          .setDescription(
            `Salut <@${member.id}>, ravi de t'accueillir parmi nous !\n\n` +
              `🔹 **Site officiel** : ${config.websiteUrl}\n` +
              `🔹 **Règlement** : accepte le règlement dans ${rulesMention} pour débloquer la communauté\n` +
              `🔹 **Tarifs & Commandes** : consulte nos offres ou ouvre un ticket !\n\n` +
              `Tu es notre **#${member.guild.memberCount}e membre** ⚡`
          )
          .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
          .setFooter({ text: `Power Service ${config.version || 'v2.0.3'} • Bienvenue !` })
          .setTimestamp();

        await ch.send({ content: `👋 Bienvenue <@${member.id}> !`, embeds: [embed], components: [row] });
      }
    } catch (err) {
      console.warn('Welcome error:', err.message);
    }
  });

  // Auto-reactions in #suggestions + Staff quick commands (!lifetime / !mensuel)
  c.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    if (serverIds && serverIds.channels && message.channel.id === serverIds.channels.suggestions) {
      await message.react('👍').catch(() => {});
      await message.react('👎').catch(() => {});
      return;
    }

    if (message.content.startsWith('!lifetime') || message.content.startsWith('!mensuel')) {
      if (!message.member.permissions.has(PermissionFlagsBits.ManageRoles)) {
        return message.reply('Commande réservée au Staff Power Service.');
      }
      const target = message.mentions.members.first();
      if (!target) return message.reply('Mentionne un membre : `!lifetime @pseudo` ou `!mensuel @pseudo`');

      const roleKey = message.content.startsWith('!lifetime') ? 'lifetime' : 'monthly';
      const roleId = serverIds && serverIds.roles && serverIds.roles[roleKey];
      if (!roleId) return message.reply("Rôle client introuvable (lance d'abord 1_CREER_LE_SERVEUR.bat).");

      await target.roles.add(roleId);
      await message.reply(
        `✅ Rôle **${roleKey === 'lifetime' ? '💎 Client Lifetime' : '⚡ Client 1 Mois'}** attribué à <@${target.id}> ! Bienvenue dans l'Espace Clients Premium ⚡`
      );
    }
  });

  // Interactive Buttons (Rules Verification + Tickets)
  c.on('interactionCreate', async (interaction) => {
    if (!interaction.isButton()) return;
    const { customId, guild, user } = interaction;

    if (customId === 'verify_accept_rules') {
      const memberRoleId = serverIds && serverIds.roles && serverIds.roles.member;
      if (!memberRoleId) {
        return interaction.reply({ content: 'Rôle Membre introuvable. Contacte le Staff.', ephemeral: true });
      }
      try {
        const member = await guild.members.fetch(user.id);
        if (member.roles.cache.has(memberRoleId)) {
          return interaction.reply({ content: '✅ Tu as déjà accepté le règlement et tu possèdes déjà le rôle **👤 Membre** !', ephemeral: true });
        }
        await member.roles.add(memberRoleId, 'Acceptation du règlement Power Service');
        return interaction.reply({
          content: '✅ **Règlement accepté !** Tu viens de recevoir le rôle **👤 Membre** et tu as maintenant accès à toute la communauté **⚡ Power Service** !',
          ephemeral: true
        });
      } catch (err) {
        return interaction.reply({ content: `Impossible d'attribuer le rôle Membre (${err.message}).`, ephemeral: true });
      }
    }

    const ticketTypes = {
      ticket_buy: {
        prefix: 'achat',
        label: '🛒 Achat / Rôle Client',
        color: 0x22c55e,
        prompt: `Indique-nous la formule souhaitée (**1 Mois — 14,99 €** ou **Lifetime — 39,99 €**) ou ton numéro de commande \`PS-...\` pour recevoir ta clé et ton rôle Client !`
      },
      ticket_key: {
        prefix: 'cle',
        label: '🔑 Problème de Clé / PayPal',
        color: 0x3b82f6,
        prompt: `Merci d'indiquer ton **numéro de commande \`PS-...\`** et l'**adresse email utilisée lors du paiement PayPal** pour qu'on vérifie immédiatement.`
      },
      ticket_support: {
        prefix: 'support',
        label: '🛠️ Support Technique',
        color: 0x06b6d4,
        prompt: `Décris ton souci (installation Windows, lien TikTok LIVE Studio, OBS...) avec une capture d'écran si possible. Un membre du Staff arrive !`
      },
      ticket_partner: {
        prefix: 'partenariat',
        label: '🤝 Partenariat / Question',
        color: 0x9333ea,
        prompt: `Présente-nous ta chaîne TikTok ou ta demande de partenariat / code promo.`
      }
    };

    if (ticketTypes[customId]) {
      const info = ticketTypes[customId];
      const cleanName = user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'membre';
      const channelName = `ticket-${info.prefix}-${cleanName}`;

      const existing = guild.channels.cache.find((ch) => ch.name === channelName);
      if (existing) {
        return interaction.reply({ content: `Tu as déjà un ticket ouvert : <#${existing.id}>`, ephemeral: true });
      }

      const staffRoleId = serverIds && serverIds.roles && serverIds.roles.staff;
      const categoryId = serverIds && serverIds.channels && serverIds.channels.ticketsCategory;

      const overwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles
          ]
        }
      ];
      if (staffRoleId) {
        overwrites.push({
          id: staffRoleId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.ManageChannels
          ]
        });
      }

      const ticketCh = await guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: categoryId || undefined,
        permissionOverwrites: overwrites,
        reason: `Ticket Power Service ouvert par ${user.tag}`
      });

      const closeRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket_close').setLabel('Fermer le ticket').setEmoji('🔒').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setLabel('Site Officiel').setEmoji('🌐').setStyle(ButtonStyle.Link).setURL(config.websiteUrl)
      );

      await ticketCh.send({
        content: `<@${user.id}>${staffRoleId ? ` <@&${staffRoleId}>` : ''}`,
        embeds: [
          new EmbedBuilder()
            .setColor(info.color)
            .setTitle(`${info.label} — Power Service`)
            .setDescription(`Bonjour <@${user.id}> !\n\n${info.prompt}`)
            .setFooter({ text: `Support officiel Power Service • ${config.supportEmail}` })
            .setTimestamp()
        ],
        components: [closeRow]
      });

      await interaction.reply({ content: `✅ Ton ticket a été ouvert : <#${ticketCh.id}>`, ephemeral: true });

      if (serverIds && serverIds.channels && serverIds.channels.logs) {
        const logCh = await guild.channels.fetch(serverIds.channels.logs).catch(() => null);
        if (logCh) await logCh.send(`🟢 Ticket ouvert : **#${ticketCh.name}** par <@${user.id}> (${info.label})`);
      }
      return;
    }

    if (customId === 'ticket_close') {
      await interaction.reply({ content: '🔒 Fermeture du ticket dans 3 secondes...' });
      if (serverIds && serverIds.channels && serverIds.channels.logs) {
        const logCh = await guild.channels.fetch(serverIds.channels.logs).catch(() => null);
        if (logCh) await logCh.send(`🔴 Ticket fermé : **#${interaction.channel.name}** par <@${user.id}>`);
      }
      setTimeout(() => interaction.channel.delete('Ticket fermé').catch(() => {}), 3000);
    }
  });
}

async function startWithFallback(tierIdx = 0) {
  const tier = INTENT_TIERS[tierIdx];
  const client = new Client({ intents: tier.intents });
  attachHandlers(client, tier);
  try {
    await client.login(BOT_TOKEN);
  } catch (err) {
    if (String(err && err.message).includes('disallowed intents') && tierIdx + 1 < INTENT_TIERS.length) {
      client.destroy();
      return startWithFallback(tierIdx + 1);
    }
    console.error('[ERREUR BOT]', err);
    process.exit(1);
  }
}

startWithFallback(0);
