# Briq plugin coverage

This inventory describes local code. 81 apps have API or file-browsing code, six offer file import or playback and 670 share a browser-based JSON connector. See [OAuth setup](PLUGIN-SETUP.md), [the 50 additional apps](PLUGIN-ACCESS.md) and [self-hosted setup](SELF-HOSTED-APPS.md).

## Account or file connectors (81)

Keys identify the account each app uses. Multiple apps can share one Drive grant.

| App | Category | Account key |
| --- | --- | --- |
| [Airtable](<https://airtable.com>) | Productivity | airtable |
| [Asana](<https://asana.com>) | Task planning | asana |
| [Basecamp](<https://basecamp.com>) | Task planning | basecamp |
| [BigCommerce](<https://bigcommerce.com>) | Commerce | bigcommerce |
| [Bitbucket](<https://bitbucket.org>) | Development | bitbucket |
| [Box](<https://box.com>) | Files | box |
| [Cal.com](<https://cal.com>) | Scheduling | calcom |
| [Calendly](<https://calendly.com>) | Scheduling | calendly |
| [Canva](<https://canva.com>) | Design | canva |
| [ClickUp](<https://clickup.com>) | Task planning | clickup |
| [Coda](<https://coda.io>) | Productivity | coda |
| [Discord](<https://discord.com>) | Communication | discord |
| [Dropbox](<https://dropbox.com>) | Files | dropbox |
| [Egnyte](<https://egnyte.com>) | Files | egnyte |
| [Figma](<https://www.figma.com/files/>) | Design | figma |
| [Framer](<https://framer.com>) | Design | framer |
| [GitHub](<https://github.com>) | Development | github |
| [GitLab](<https://gitlab.com>) | Development | gitlab |
| [Gmail](<https://mail.google.com/mail/>) | Communication | gmail |
| [Google Calendar](<https://calendar.google.com>) | Scheduling | google |
| [Google Chat](<https://chat.google.com>) | Communication | googlechat |
| [Google Docs](<https://docs.google.com/document/>) | Productivity | drive |
| [Google Drawings](<https://docs.google.com/drawings/>) | Design | drive |
| [Google Drive](<https://drive.google.com>) | Files | drive |
| [Google Forms](<https://docs.google.com/forms/>) | Forms | drive |
| [Google Keep](<https://keep.google.com>) | Productivity | keep |
| [Google Meet](<https://meet.google.com>) | Meetings | googlemeet |
| [Google Sheets](<https://docs.google.com/spreadsheets/>) | Productivity | drive |
| [Google Sites](<https://sites.google.com>) | Development | drive |
| [Google Slides](<https://docs.google.com/presentation/>) | Productivity | drive |
| [Google Tasks](<https://tasks.google.com>) | Task planning | googletasks |
| [Google Vids](<https://vids.google.com>) | Design | drive |
| [Intercom](<https://intercom.com>) | Communication | intercom |
| [Jira](<https://www.atlassian.com/software/jira>) | Task planning | jira |
| [Jotform](<https://jotform.com>) | Forms | jotform |
| [Linear](<https://linear.app>) | Task planning | linear |
| [Make](<https://make.com>) | Automation | make |
| [Microsoft Clipchamp](<https://clipchamp.com>) | Design | onedrive |
| [Microsoft Excel](<https://excel.cloud.microsoft>) | Productivity | onedrive |
| [Microsoft Lists](<https://lists.live.com>) | Productivity | lists |
| [Microsoft Loop](<https://loop.cloud.microsoft>) | Productivity | onedrive |
| [Microsoft OneDrive](<https://onedrive.live.com>) | Files | onedrive |
| [Microsoft OneNote](<https://onenote.com>) | Productivity | onenote |
| [Microsoft Outlook](<https://outlook.cloud.microsoft>) | Communication | outlook |
| [Microsoft Planner](<https://planner.cloud.microsoft>) | Task planning | planner |
| [Microsoft Power Apps](<https://make.powerapps.com>) | Development | powerapps |
| [Microsoft Power Automate](<https://make.powerautomate.com>) | Automation | automate |
| [Microsoft Power BI](<https://app.powerbi.com>) | Analytics | powerbi |
| [Microsoft PowerPoint](<https://powerpoint.cloud.microsoft>) | Productivity | onedrive |
| [Microsoft SharePoint](<https://m365.cloud.microsoft/apps/>) | Files | sharepoint |
| [Microsoft Teams](<https://teams.microsoft.com>) | Communication | teams |
| [Microsoft To Do](<https://to-do.live.com>) | Task planning | todo |
| [Microsoft Visio](<https://visio.cloud.microsoft>) | Design | onedrive |
| [Microsoft Whiteboard](<https://whiteboard.microsoft.com>) | Design | onedrive |
| [Microsoft Word](<https://word.cloud.microsoft>) | Productivity | onedrive |
| [Miro](<https://miro.com>) | Productivity | miro |
| [Monday.com](<https://monday.com>) | Task planning | monday |
| [n8n](<https://n8n.io>) | Automation | n8n |
| [Notion](<https://notion.so>) | Productivity | notion |
| [Penpot](<https://penpot.app>) | Design | penpot |
| [Postman](<https://postman.com>) | Development | postman |
| [Shopify](<https://admin.shopify.com/>) | Commerce | shopify |
| [Slack](<https://slack.com>) | Communication | slack |
| [Square](<https://squareup.com>) | Commerce | square |
| [Stripe](<https://stripe.com>) | Commerce | stripe |
| [SurveyMonkey](<https://surveymonkey.com>) | Forms | surveymonkey |
| [Tableau](<https://tableau.com>) | Analytics | tableau |
| [Tally](<https://tally.so>) | Forms | tally |
| [Todoist](<https://todoist.com>) | Task planning | todoist |
| [Trello](<https://trello.com>) | Task planning | trello |
| [Twist](<https://twist.com>) | Communication | twist |
| [Typeform](<https://typeform.com>) | Forms | typeform |
| [Unsplash](<https://unsplash.com>) | Design | unsplash |
| [Vercel](<https://vercel.com>) | Development | vercel |
| [Webex](<https://webex.com>) | Meetings | webex |
| [Webflow](<https://webflow.com>) | Design | webflow |
| [Whereby](<https://whereby.com>) | Meetings | whereby |
| [WooCommerce](<https://woocommerce.com>) | Commerce | woo |
| [Zapier](<https://zapier.com>) | Automation | zapier |
| [Zendesk](<https://zendesk.com>) | Communication | zendesk |
| [Zoom](<https://zoom.us>) | Meetings | zoom |

## File imports and recording playback (6)

These actions do not require account credentials or provide account sync.

| App | Category | Status |
| --- | --- | --- |
| [Adobe Express](<https://express.adobe.com>) | Design | File import |
| [Doodle](<https://doodle.com>) | Scheduling | File import |
| [Evernote](<https://evernote.com>) | Productivity | File import |
| [Loom](<https://loom.com>) | Meetings | Recording embed |
| [Microsoft Forms](<https://forms.office.com>) | Forms | File import |
| [WeTransfer](<https://wetransfer.com>) | Files | File import |

## Self-hosted servers (670)

These links identify projects. Open Plugins → Self-hosted and supply your own read-only JSON endpoint. Support depends on the installation and its browser access settings.

| App | Category | Status |
| --- | --- | --- |
| [4ga Boards](<https://4gaboards.com>) | Projects | User-supplied JSON endpoint |
| [Aastro](<https://capricont.github.io/aastro-docs/>) | Development | User-supplied JSON endpoint |
| [Accent](<https://www.accent.reviews/>) | Development | User-supplied JSON endpoint |
| [Activepieces](<https://www.activepieces.com>) | Automation | User-supplied JSON endpoint |
| [ActivityWatch](<https://activitywatch.net>) | Projects | User-supplied JSON endpoint |
| [Actual](<https://actualbudget.org>) | Business | User-supplied JSON endpoint |
| [admidio](<https://www.admidio.org/>) | Business | User-supplied JSON endpoint |
| [Adminer](<https://www.adminer.org/>) | Analytics | User-supplied JSON endpoint |
| [Aimeos](<https://aimeos.org/>) | Commerce | User-supplied JSON endpoint |
| [Akkoma](<https://akkoma.social/>) | Communication | User-supplied JSON endpoint |
| [Alf.io](<https://alf.io/>) | Scheduling | User-supplied JSON endpoint |
| [Alfresco Community Edition](<https://www.alfresco.com/products/community/download>) | Publishing | User-supplied JSON endpoint |
| [AmuseWiki](<https://amusewiki.org/>) | Productivity | User-supplied JSON endpoint |
| [ANALOG](<https://github.com/orangecoloured/analog>) | Analytics | User-supplied JSON endpoint |
| [Answer](<https://answer.apache.org>) | Communication | User-supplied JSON endpoint |
| [Antville](<https://antville.org>) | Publishing | User-supplied JSON endpoint |
| [AnyCable](<https://anycable.io/>) | Communication | User-supplied JSON endpoint |
| [Apache Airflow](<https://airflow.apache.org/>) | Automation | User-supplied JSON endpoint |
| [Apache Superset](<https://superset.apache.org/>) | Analytics | User-supplied JSON endpoint |
| [Apaxy](<https://oupala.github.io/apaxy/>) | Files | User-supplied JSON endpoint |
| [Apostrophe](<https://apostrophecms.com/>) | Publishing | User-supplied JSON endpoint |
| [AppFlowy](<https://appflowy.io/>) | Projects | User-supplied JSON endpoint |
| [Apprise](<https://github.com/caronc/apprise>) | Communication | User-supplied JSON endpoint |
| [Appsmith](<https://www.appsmith.com/>) | Development | User-supplied JSON endpoint |
| [Appwrite](<https://appwrite.io>) | Development | User-supplied JSON endpoint |
| [Aptabase](<https://aptabase.com/>) | Analytics | User-supplied JSON endpoint |
| [Artalk](<https://artalk.js.org/>) | Communication | User-supplied JSON endpoint |
| [AsmBB](<https://board.asm32.info>) | Communication | User-supplied JSON endpoint |
| [Atheos](<https://www.atheos.io>) | Development | User-supplied JSON endpoint |
| [Atomic Server](<https://atomicserver.eu/>) | Productivity | User-supplied JSON endpoint |
| [Automad](<https://automad.org/>) | Publishing | User-supplied JSON endpoint |
| [Automatisch](<https://automatisch.io>) | Automation | User-supplied JSON endpoint |
| [Awesome Sysadmin](<https://github.com/awesome-foss/awesome-sysadmin>) | Productivity | User-supplied JSON endpoint |
| [Azimutt](<https://azimutt.app>) | Analytics | User-supplied JSON endpoint |
| [Backdrop CMS](<https://backdropcms.org/>) | Publishing | User-supplied JSON endpoint |
| [Bagisto](<https://bagisto.com/en/>) | Commerce | User-supplied JSON endpoint |
| [Baïkal](<https://sabre.io/baikal/>) | Scheduling | User-supplied JSON endpoint |
| [Baserow](<https://baserow.io/>) | Analytics | User-supplied JSON endpoint |
| [Beaver Habit Tracker](<https://github.com/daya0576/beaverhabits>) | Projects | User-supplied JSON endpoint |
| [Bencher](<https://bencher.dev/>) | Development | User-supplied JSON endpoint |
| [Betula](<https://joinbetula.org>) | Productivity | User-supplied JSON endpoint |
| [bewCloud](<https://bewcloud.com>) | Files | User-supplied JSON endpoint |
| [BigBlueButton](<https://bigbluebutton.org/>) | Meetings | User-supplied JSON endpoint |
| [Bigcapital](<https://bigcapital.app/>) | Business | User-supplied JSON endpoint |
| [Bitcart](<https://bitcart.ai>) | Business | User-supplied JSON endpoint |
| [Bitpoll](<https://github.com/fsinfuhh/Bitpoll>) | Forms | User-supplied JSON endpoint |
| [Blinko](<https://blinko.space/>) | Productivity | User-supplied JSON endpoint |
| [bloglite](<https://github.com/rikhuijzer/bloglite>) | Publishing | User-supplied JSON endpoint |
| [Bolt CMS](<https://boltcms.io/>) | Publishing | User-supplied JSON endpoint |
| [BookStack](<https://www.bookstackapp.com/>) | Productivity | User-supplied JSON endpoint |
| [Bottle Rocket](<https://bottle-rocket.app/>) | Productivity | User-supplied JSON endpoint |
| [Bracket](<https://docs.bracketapp.nl/>) | Forms | User-supplied JSON endpoint |
| [BTCPay Server](<https://btcpayserver.org/>) | Business | User-supplied JSON endpoint |
| [BuddyPress](<https://buddypress.org/about/>) | Communication | User-supplied JSON endpoint |
| [Budget Board](<https://budgetboard.net/>) | Business | User-supplied JSON endpoint |
| [BugPin](<https://bugpin.io>) | Projects | User-supplied JSON endpoint |
| [Bugzilla](<https://www.bugzilla.org/>) | Projects | User-supplied JSON endpoint |
| [Buku](<https://github.com/jarun/Buku>) | Productivity | User-supplied JSON endpoint |
| [Bytebase](<https://www.bytebase.com/>) | Analytics | User-supplied JSON endpoint |
| [Cal.diy](<https://cal.diy/>) | Scheduling | User-supplied JSON endpoint |
| [Cannery](<https://cannery.app>) | Commerce | User-supplied JSON endpoint |
| [Canvas LMS](<https://www.instructure.com/canvas/>) | Learning | User-supplied JSON endpoint |
| [CellarBoss](<https://cellarboss.org>) | Commerce | User-supplied JSON endpoint |
| [Centrifugo](<https://centrifugal.dev/>) | Communication | User-supplied JSON endpoint |
| [Cgit](<https://git.zx2c4.com/cgit/about/>) | Projects | User-supplied JSON endpoint |
| [Chamilo LMS](<https://chamilo.org/>) | Learning | User-supplied JSON endpoint |
| [changedetection.io](<https://changedetection.io/>) | Automation | User-supplied JSON endpoint |
| [Chartbrew](<https://chartbrew.com>) | Analytics | User-supplied JSON endpoint |
| [ChartDB](<https://chartdb.io/>) | Analytics | User-supplied JSON endpoint |
| [Chevereto](<https://chevereto.com/>) | Design | User-supplied JSON endpoint |
| [ChiefOnboarding](<https://chiefonboarding.com>) | Automation | User-supplied JSON endpoint |
| [Chitchatter](<https://chitchatter.im/>) | Communication | User-supplied JSON endpoint |
| [Chobble Tickets](<https://tickets.chobble.com>) | Scheduling | User-supplied JSON endpoint |
| [Christmas Community](<https://github.com/Wingysam/Christmas-Community>) | Forms | User-supplied JSON endpoint |
| [ChronoFrame](<https://chronoframe.bh8.ga/>) | Design | User-supplied JSON endpoint |
| [Chyrp Lite](<https://chyrplite.net>) | Publishing | User-supplied JSON endpoint |
| [Citadel](<https://www.citadel.org/>) | Productivity | User-supplied JSON endpoint |
| [Claper](<https://claper.co/>) | Forms | User-supplied JSON endpoint |
| [ClearFlask](<https://clearflask.com>) | Forms | User-supplied JSON endpoint |
| [CloudBeaver](<https://dbeaver.com/>) | Analytics | User-supplied JSON endpoint |
| [Cloudreve](<https://cloudreve.org/>) | Files | User-supplied JSON endpoint |
| [ClyoCloud](<https://clyo.cloud/>) | Files | User-supplied JSON endpoint |
| [CMS Made Simple](<https://www.cmsmadesimple.org/>) | Publishing | User-supplied JSON endpoint |
| [Cockpit](<https://getcockpit.com>) | Publishing | User-supplied JSON endpoint |
| [code-server](<https://github.com/coder/code-server>) | Development | User-supplied JSON endpoint |
| [Coder](<https://coder.com/>) | Development | User-supplied JSON endpoint |
| [Colanode](<https://colanode.com>) | Productivity | User-supplied JSON endpoint |
| [Collabora Online Development Edition](<https://www.collaboraoffice.com/code>) | Productivity | User-supplied JSON endpoint |
| [Compass](<https://adinhodovic.github.io/compass/>) | Analytics | User-supplied JSON endpoint |
| [Concrete 5 CMS](<https://www.concretecms.com>) | Publishing | User-supplied JSON endpoint |
| [Conduit](<https://conduit.rs/>) | Communication | User-supplied JSON endpoint |
| [Contao](<https://contao.org/>) | Publishing | User-supplied JSON endpoint |
| [Continuwuity](<https://continuwuity.org/>) | Communication | User-supplied JSON endpoint |
| [copyparty](<https://github.com/9001/copyparty>) | Files | User-supplied JSON endpoint |
| [Coral](<https://coralproject.net/>) | Communication | User-supplied JSON endpoint |
| [CoreShop](<https://www.coreshop.org>) | Commerce | User-supplied JSON endpoint |
| [Corteza](<https://docs.cortezaproject.org>) | Business | User-supplied JSON endpoint |
| [CouchCMS](<https://www.couchcms.com/>) | Publishing | User-supplied JSON endpoint |
| [Countly Community Edition](<https://count.ly>) | Analytics | User-supplied JSON endpoint |
| [Cozy Cloud](<https://cozy.io/>) | Productivity | User-supplied JSON endpoint |
| [Cronicle](<https://cronicle.net/>) | Automation | User-supplied JSON endpoint |
| [Cronmaster](<https://github.com/fccview/cronmaster>) | Automation | User-supplied JSON endpoint |
| [CryptPad](<https://cryptpad.org>) | Productivity | User-supplied JSON endpoint |
| [Cypht](<https://cypht.org>) | Communication | User-supplied JSON endpoint |
| [d8a.tech](<https://d8a.tech>) | Analytics | User-supplied JSON endpoint |
| [d9](<https://d9.webcapsule.io>) | Analytics | User-supplied JSON endpoint |
| [Dagu](<https://docs.dagu.cloud/>) | Automation | User-supplied JSON endpoint |
| [DailyTxT](<https://github.com/PhiTux/DailyTxT>) | Productivity | User-supplied JSON endpoint |
| [Damselfly](<https://damselfly.info>) | Design | User-supplied JSON endpoint |
| [Dashy](<https://dashy.to/>) | Analytics | User-supplied JSON endpoint |
| [Databag](<https://github.com/balzack/databag>) | Communication | User-supplied JSON endpoint |
| [Databunker](<https://databunker.org/>) | Analytics | User-supplied JSON endpoint |
| [datannur](<https://datannur.com>) | Analytics | User-supplied JSON endpoint |
| [Datasette](<https://datasette.io/>) | Analytics | User-supplied JSON endpoint |
| [DAViCal](<https://www.davical.org/>) | Scheduling | User-supplied JSON endpoint |
| [Davis](<https://github.com/tchapi/davis>) | Scheduling | User-supplied JSON endpoint |
| [dayGLANCE](<https://dayglance.app>) | Projects | User-supplied JSON endpoint |
| [Deleterr](<https://github.com/rfsbraz/deleterr>) | Design | User-supplied JSON endpoint |
| [DePay](<https://depay.com>) | Business | User-supplied JSON endpoint |
| [diaspora*](<https://diasporafoundation.org/>) | Communication | User-supplied JSON endpoint |
| [Digibunch](<https://ladigitale.dev/digibunch/#/>) | Productivity | User-supplied JSON endpoint |
| [Digimindmap](<https://ladigitale.dev/digimindmap/#/>) | Productivity | User-supplied JSON endpoint |
| [Digipad](<https://digipad.app/>) | Productivity | User-supplied JSON endpoint |
| [Digiscreen](<https://ladigitale.dev/digiscreen/>) | Learning | User-supplied JSON endpoint |
| [Digislides](<https://ladigitale.dev/digislides/>) | Productivity | User-supplied JSON endpoint |
| [Digistorm](<https://digistorm.app/>) | Productivity | User-supplied JSON endpoint |
| [Digitools](<https://ladigitale.dev/digitools>) | Learning | User-supplied JSON endpoint |
| [Digiwall](<https://digiwall.app/>) | Productivity | User-supplied JSON endpoint |
| [Directory Lister](<https://www.directorylister.com/>) | Files | User-supplied JSON endpoint |
| [Discourse](<https://www.discourse.org/>) | Communication | User-supplied JSON endpoint |
| [Dittofeed](<https://www.dittofeed.com>) | Automation | User-supplied JSON endpoint |
| [Django-CRM](<https://DjangoCRM.github.io/info/>) | Business | User-supplied JSON endpoint |
| [django-wiki](<https://github.com/django-wiki/django-wiki>) | Productivity | User-supplied JSON endpoint |
| [docassemble](<https://docassemble.org/>) | Forms | User-supplied JSON endpoint |
| [docmost Community Edition](<https://docmost.com/>) | Productivity | User-supplied JSON endpoint |
| [Docs](<https://docs.numerique.gouv.fr/>) | Productivity | User-supplied JSON endpoint |
| [Docspell](<https://docspell.org>) | Productivity | User-supplied JSON endpoint |
| [Documenso](<https://documenso.com>) | Productivity | User-supplied JSON endpoint |
| [Documize](<https://documize.com>) | Productivity | User-supplied JSON endpoint |
| [Docuseal](<https://www.docuseal.co>) | Productivity | User-supplied JSON endpoint |
| [Dokuwiki](<https://www.dokuwiki.org/DokuWiki>) | Productivity | User-supplied JSON endpoint |
| [Dolibarr](<https://www.dolibarr.org/>) | Business | User-supplied JSON endpoint |
| [Donetick](<https://donetick.com>) | Projects | User-supplied JSON endpoint |
| [Dotclear](<https://git.dotclear.org/dev/dotclear>) | Publishing | User-supplied JSON endpoint |
| [draw.io](<https://draw.io>) | Productivity | User-supplied JSON endpoint |
| [drawDB](<https://www.drawdb.app>) | Analytics | User-supplied JSON endpoint |
| [DreamFactory](<https://www.dreamfactory.com/>) | Development | User-supplied JSON endpoint |
| [Druid](<https://druid.apache.org>) | Analytics | User-supplied JSON endpoint |
| [Drupal](<https://www.drupal.org/>) | Publishing | User-supplied JSON endpoint |
| [Drupal Commerce](<https://drupalcommerce.org>) | Commerce | User-supplied JSON endpoint |
| [Easy!Appointments](<https://easyappointments.org/>) | Scheduling | User-supplied JSON endpoint |
| [Ech0](<https://ech0.app/>) | Publishing | User-supplied JSON endpoint |
| [Eclipse Che](<https://www.eclipse.org/che/>) | Development | User-supplied JSON endpoint |
| [Econumo](<https://econumo.com>) | Business | User-supplied JSON endpoint |
| [EDA](<https://github.com/jortilles/EDA>) | Analytics | User-supplied JSON endpoint |
| [edX](<https://www.edx.org/>) | Learning | User-supplied JSON endpoint |
| [egroupware](<https://www.egroupware.org/>) | Productivity | User-supplied JSON endpoint |
| [eLabFTW](<https://www.elabftw.net>) | Publishing | User-supplied JSON endpoint |
| [Element](<https://element.io>) | Communication | User-supplied JSON endpoint |
| [Elengrab](<https://github.com/neosy/elengrab>) | Design | User-supplied JSON endpoint |
| [Elgg](<https://elgg.org/>) | Communication | User-supplied JSON endpoint |
| [Enigma 1/2 BBS](<https://nuskooler.github.io/enigma-bbs/>) | Communication | User-supplied JSON endpoint |
| [Ente](<https://ente.com/>) | Design | User-supplied JSON endpoint |
| [ERPNext](<https://frappe.io/erpnext>) | Business | User-supplied JSON endpoint |
| [Espial](<https://github.com/jonschoning/espial>) | Productivity | User-supplied JSON endpoint |
| [EspoCRM](<https://www.espocrm.com/>) | Business | User-supplied JSON endpoint |
| [Etherpad](<https://etherpad.org/>) | Productivity | User-supplied JSON endpoint |
| [EventSchedule](<https://eventschedule.com/>) | Forms | User-supplied JSON endpoint |
| [Ever Gauzy](<https://gauzy.co>) | Projects | User-supplied JSON endpoint |
| [EveryDocs](<https://github.com/jonashellmann/everydocs-core>) | Productivity | User-supplied JSON endpoint |
| [Evidence](<https://evidence.dev>) | Analytics | User-supplied JSON endpoint |
| [Expensave](<https://github.com/algirdasc/expensave>) | Business | User-supplied JSON endpoint |
| [Expressa](<https://github.com/thomas4019/expressa>) | Publishing | User-supplied JSON endpoint |
| [ezbookkeeping](<https://ezbookkeeping.mayswind.net/>) | Business | User-supplied JSON endpoint |
| [Family Accounting Tool](<https://github.com/nymanjens/facto>) | Business | User-supplied JSON endpoint |
| [farmOS](<https://farmos.org/>) | Business | User-supplied JSON endpoint |
| [Fava](<https://beancount.github.io/fava/>) | Business | User-supplied JSON endpoint |
| [Faved](<https://faved.to/>) | Productivity | User-supplied JSON endpoint |
| [Featbit](<https://www.featbit.co/>) | Development | User-supplied JSON endpoint |
| [Feather Wiki](<https://feather.wiki>) | Productivity | User-supplied JSON endpoint |
| [Fider](<https://fider.io>) | Forms | User-supplied JSON endpoint |
| [FileGator](<https://filegator.io/>) | Files | User-supplied JSON endpoint |
| [FileRise](<https://github.com/error311/FileRise>) | Files | User-supplied JSON endpoint |
| [Filestash](<https://www.filestash.app/>) | Files | User-supplied JSON endpoint |
| [Firefly III](<https://firefly-iii.org/>) | Business | User-supplied JSON endpoint |
| [Firefox Account Server](<https://mozilla-services.readthedocs.io/en/latest/howtos/run-fxa.html>) | Productivity | User-supplied JSON endpoint |
| [Flagsmith](<https://flagsmith.com>) | Development | User-supplied JSON endpoint |
| [Flarum](<https://flarum.org>) | Communication | User-supplied JSON endpoint |
| [flatnotes](<https://github.com/dullage/flatnotes>) | Productivity | User-supplied JSON endpoint |
| [FlatPress](<https://flatpress.org/>) | Publishing | User-supplied JSON endpoint |
| [Flipt](<https://flipt.io>) | Development | User-supplied JSON endpoint |
| [flowctl](<https://flowctl.net>) | Automation | User-supplied JSON endpoint |
| [Fluxer](<https://fluxer.com>) | Communication | User-supplied JSON endpoint |
| [Forgejo](<https://forgejo.org>) | Projects | User-supplied JSON endpoint |
| [Formbricks](<https://formbricks.com>) | Forms | User-supplied JSON endpoint |
| [FOSSBilling](<https://fossbilling.org/>) | Business | User-supplied JSON endpoint |
| [Fossil](<https://www.fossil-scm.org/index.html/doc/trunk/www/index.wiki>) | Projects | User-supplied JSON endpoint |
| [Framadate](<https://framadate.org/abc/>) | Forms | User-supplied JSON endpoint |
| [Frappe Helpdesk](<https://frappe.io/helpdesk>) | Projects | User-supplied JSON endpoint |
| [Frappe HR](<https://frappe.io/hr>) | Business | User-supplied JSON endpoint |
| [FreeScout](<https://freescout.net/>) | Projects | User-supplied JSON endpoint |
| [Friendica](<https://friendi.ca/>) | Communication | User-supplied JSON endpoint |
| [Fusio](<https://www.fusio-project.org/>) | Development | User-supplied JSON endpoint |
| [Galene](<https://galene.org/>) | Meetings | User-supplied JSON endpoint |
| [Galette](<https://galette.eu/>) | Business | User-supplied JSON endpoint |
| [Gancio](<https://gancio.org/>) | Forms | User-supplied JSON endpoint |
| [GarageHQ](<https://garagehq.deuxfleurs.fr/>) | Files | User-supplied JSON endpoint |
| [gathio](<https://docs.gath.io/>) | Forms | User-supplied JSON endpoint |
| [Gerrit](<https://www.gerritcodereview.com/>) | Projects | User-supplied JSON endpoint |
| [Ghost](<https://ghost.org/>) | Publishing | User-supplied JSON endpoint |
| [Ghostfolio](<https://ghostfol.io/>) | Business | User-supplied JSON endpoint |
| [Gibbon](<https://gibbonedu.org/>) | Learning | User-supplied JSON endpoint |
| [Git Annex](<https://git-annex.branchable.com/>) | Files | User-supplied JSON endpoint |
| [gitbucket](<https://gitbucket.github.io/>) | Projects | User-supplied JSON endpoint |
| [Gitea](<https://gitea.com>) | Projects | User-supplied JSON endpoint |
| [Gitit](<https://github.com/jgm/gitit>) | Productivity | User-supplied JSON endpoint |
| [Glance](<https://github.com/glanceapp/glance>) | Analytics | User-supplied JSON endpoint |
| [GlitchTip](<https://glitchtip.com>) | Projects | User-supplied JSON endpoint |
| [GlobaLeaks](<https://www.globaleaks.org/>) | Communication | User-supplied JSON endpoint |
| [GNUnet](<https://gnunet.org/>) | Communication | User-supplied JSON endpoint |
| [GO Feature Flag](<https://gofeatureflag.org>) | Development | User-supplied JSON endpoint |
| [GoatCounter](<https://www.goatcounter.com>) | Analytics | User-supplied JSON endpoint |
| [gobookmarks](<https://github.com/arran4/gobookmarks>) | Analytics | User-supplied JSON endpoint |
| [gocron](<https://github.com/flohoss/gocron>) | Automation | User-supplied JSON endpoint |
| [Gogs](<https://gogs.io/>) | Projects | User-supplied JSON endpoint |
| [Gotenberg](<https://gotenberg.dev>) | Productivity | User-supplied JSON endpoint |
| [Gotify](<https://gotify.net/>) | Communication | User-supplied JSON endpoint |
| [GoToSocial](<https://docs.gotosocial.org/en/latest/>) | Communication | User-supplied JSON endpoint |
| [Graphweaver](<https://graphweaver.com/>) | Development | User-supplied JSON endpoint |
| [Grist](<https://getgrist.com/>) | Productivity | User-supplied JSON endpoint |
| [grocy](<https://grocy.info/>) | Business | User-supplied JSON endpoint |
| [Group Office](<https://www.group-office.com>) | Productivity | User-supplied JSON endpoint |
| [GRR](<https://grr.devome.com/?lang=en>) | Business | User-supplied JSON endpoint |
| [Habitat](<https://gethabitat.org/>) | Communication | User-supplied JSON endpoint |
| [Halo](<https://www.halo.run>) | Development | User-supplied JSON endpoint |
| [HamsterBase Tasks](<https://tasks.hamsterbase.com>) | Projects | User-supplied JSON endpoint |
| [HandBrake Web](<https://github.com/TheNickOfTime/handbrake-web>) | Automation | User-supplied JSON endpoint |
| [Harbor](<https://goharbor.io/>) | Files | User-supplied JSON endpoint |
| [Hasura](<https://hasura.io>) | Development | User-supplied JSON endpoint |
| [Hatsu](<https://hatsu.cli.rs/>) | Communication | User-supplied JSON endpoint |
| [Haven](<https://havenweb.org/>) | Publishing | User-supplied JSON endpoint |
| [Healthchecks](<https://healthchecks.io/>) | Automation | User-supplied JSON endpoint |
| [HedgeDoc](<https://hedgedoc.org/>) | Productivity | User-supplied JSON endpoint |
| [Heimdall](<https://heimdall.site/>) | Analytics | User-supplied JSON endpoint |
| [Helium](<https://www.heliumedu.com>) | Learning | User-supplied JSON endpoint |
| [HeyForm](<https://heyform.net>) | Forms | User-supplied JSON endpoint |
| [Hi.Events](<https://hi.events>) | Scheduling | User-supplied JSON endpoint |
| [HitKeep](<https://hitkeep.com/>) | Analytics | User-supplied JSON endpoint |
| [hitobito](<https://hitobito.com>) | Forms | User-supplied JSON endpoint |
| [Homarr](<https://homarr.dev>) | Analytics | User-supplied JSON endpoint |
| [HomeBox (SysAdminsMedia)](<https://homebox.software/>) | Commerce | User-supplied JSON endpoint |
| [HomeGallery](<https://home-gallery.org>) | Design | User-supplied JSON endpoint |
| [Homepage by gethomepage](<https://github.com/gethomepage/homepage>) | Analytics | User-supplied JSON endpoint |
| [Homepage by tomershvueli](<https://github.com/tomershvueli/homepage>) | Analytics | User-supplied JSON endpoint |
| [Homer](<https://github.com/homer-dashboard/homer>) | Analytics | User-supplied JSON endpoint |
| [Hopp](<https://gethopp.app>) | Development | User-supplied JSON endpoint |
| [Hoppscotch Community Edition](<https://hoppscotch.io>) | Development | User-supplied JSON endpoint |
| [Houndarr](<https://av1155.github.io/houndarr/>) | Design | User-supplied JSON endpoint |
| [HTMLy](<https://www.htmly.com/>) | Publishing | User-supplied JSON endpoint |
| [Hubleys](<https://github.com/knrdl/hubleys-dashboard>) | Analytics | User-supplied JSON endpoint |
| [Hubzilla](<https://hubzilla.org>) | Communication | User-supplied JSON endpoint |
| [Huginn](<https://github.com/huginn/huginn>) | Automation | User-supplied JSON endpoint |
| [Huly](<https://huly.io>) | Projects | User-supplied JSON endpoint |
| [HumHub](<https://www.humhub.org/>) | Communication | User-supplied JSON endpoint |
| [HyperKitty](<https://wiki.list.org/HyperKitty>) | Communication | User-supplied JSON endpoint |
| [Hyphanet](<https://hyphanet.org/>) | Communication | User-supplied JSON endpoint |
| [I, Librarian](<https://i-librarian.net>) | Productivity | User-supplied JSON endpoint |
| [Iceshrimp.NET](<https://iceshrimp.net>) | Communication | User-supplied JSON endpoint |
| [Ideon](<https://www.theideon.com>) | Projects | User-supplied JSON endpoint |
| [IFM](<https://github.com/misterunknown/ifm>) | Files | User-supplied JSON endpoint |
| [IHateMoney](<https://ihatemoney.org/>) | Business | User-supplied JSON endpoint |
| [ILIAS](<https://www.ilias.de>) | Learning | User-supplied JSON endpoint |
| [Immich](<https://immich.app/>) | Design | User-supplied JSON endpoint |
| [Immich Kiosk](<https://github.com/damongolding/immich-kiosk>) | Design | User-supplied JSON endpoint |
| [indico](<https://getindico.io/>) | Meetings | User-supplied JSON endpoint |
| [INGInious](<https://inginious.org/?lang=en>) | Learning | User-supplied JSON endpoint |
| [Inventaire](<https://inventaire.io/welcome>) | Commerce | User-supplied JSON endpoint |
| [Inventree](<https://docs.inventree.org/en/latest/>) | Commerce | User-supplied JSON endpoint |
| [InvoicePlane](<https://www.invoiceplane.com/>) | Business | User-supplied JSON endpoint |
| [InvoiceShelf](<https://invoiceshelf.com/>) | Business | User-supplied JSON endpoint |
| [Isso](<https://isso-comments.de/>) | Communication | User-supplied JSON endpoint |
| [ITFlow](<https://itflow.org>) | Projects | User-supplied JSON endpoint |
| [Jami](<https://jami.net/>) | Communication | User-supplied JSON endpoint |
| [Janus](<https://janus.conf.meetecho.com/>) | Meetings | User-supplied JSON endpoint |
| [Jitsi Meet](<https://jitsi.org/Projects/JitsiMeet>) | Meetings | User-supplied JSON endpoint |
| [Jitsi Video Bridge](<https://jitsi.org/Projects/JitsiVideobridge>) | Meetings | User-supplied JSON endpoint |
| [Joomla!](<https://www.joomla.org/>) | Publishing | User-supplied JSON endpoint |
| [Joplin](<https://joplinapp.org/>) | Productivity | User-supplied JSON endpoint |
| [Jotty](<https://jotty.page>) | Productivity | User-supplied JSON endpoint |
| [Judge0 CE](<https://judge0.com>) | Development | User-supplied JSON endpoint |
| [JupyterLab](<https://jupyterlab.readthedocs.io/en/stable/>) | Development | User-supplied JSON endpoint |
| [Kan](<https://kan.bn/>) | Projects | User-supplied JSON endpoint |
| [Kanboard](<https://kanboard.org/>) | Projects | User-supplied JSON endpoint |
| [Kaneo](<https://kaneo.app/>) | Projects | User-supplied JSON endpoint |
| [Karakeep](<https://karakeep.app/>) | Productivity | User-supplied JSON endpoint |
| [Keeper.sh](<https://keeper.sh/>) | Scheduling | User-supplied JSON endpoint |
| [Keila](<https://www.keila.io>) | Communication | User-supplied JSON endpoint |
| [Kept Notes](<https://keepitkept.xyz>) | Projects | User-supplied JSON endpoint |
| [Kestra](<https://kestra.io>) | Automation | User-supplied JSON endpoint |
| [KeystoneJS](<https://keystonejs.com/>) | Publishing | User-supplied JSON endpoint |
| [Kibitzr](<https://kibitzr.github.io>) | Automation | User-supplied JSON endpoint |
| [Kill Bill](<https://killbill.io/>) | Business | User-supplied JSON endpoint |
| [Kimai](<https://www.kimai.org/>) | Projects | User-supplied JSON endpoint |
| [Kinto](<https://kinto.readthedocs.org>) | Files | User-supplied JSON endpoint |
| [Known](<https://withknown.com/>) | Publishing | User-supplied JSON endpoint |
| [Kong](<https://konghq.com/kong/>) | Development | User-supplied JSON endpoint |
| [Krayin](<https://krayincrm.com/>) | Business | User-supplied JSON endpoint |
| [Kresus](<https://kresus.org/>) | Business | User-supplied JSON endpoint |
| [Lago](<https://www.getlago.com/>) | Business | User-supplied JSON endpoint |
| [Langfuse](<https://langfuse.com>) | Development | User-supplied JSON endpoint |
| [LeafWiki](<https://github.com/perber/leafwiki>) | Productivity | User-supplied JSON endpoint |
| [Leantime](<https://leantime.io>) | Projects | User-supplied JSON endpoint |
| [LedgerSMB](<https://ledgersmb.org/>) | Business | User-supplied JSON endpoint |
| [Lemmy](<https://join-lemmy.org/>) | Communication | User-supplied JSON endpoint |
| [Leon](<https://getleon.ai>) | Automation | User-supplied JSON endpoint |
| [LibreBooking](<https://librebooking.readthedocs.io/>) | Scheduling | User-supplied JSON endpoint |
| [LibreDB Studio](<https://libredb.org>) | Analytics | User-supplied JSON endpoint |
| [Libredesk](<https://libredesk.io/>) | Projects | User-supplied JSON endpoint |
| [LibreKB](<https://librekb.com/>) | Productivity | User-supplied JSON endpoint |
| [LibrePhotos](<https://github.com/LibrePhotos/librephotos>) | Design | User-supplied JSON endpoint |
| [Lidarr](<https://lidarr.audio/>) | Design | User-supplied JSON endpoint |
| [Limbas](<https://www.limbas.com/en/>) | Analytics | User-supplied JSON endpoint |
| [LimeSurvey](<https://www.limesurvey.org>) | Forms | User-supplied JSON endpoint |
| [Lingarr](<https://lingarr.com>) | Design | User-supplied JSON endpoint |
| [LinkAce](<https://www.linkace.org/>) | Productivity | User-supplied JSON endpoint |
| [linkding](<https://linkding.link/>) | Productivity | User-supplied JSON endpoint |
| [LinkStack](<https://linkstack.org/>) | Analytics | User-supplied JSON endpoint |
| [LinkWarden](<https://linkwarden.app/>) | Productivity | User-supplied JSON endpoint |
| [Listaway](<https://github.com/jeffrpowell/listaway/>) | Projects | User-supplied JSON endpoint |
| [Listmonk](<https://listmonk.app/>) | Communication | User-supplied JSON endpoint |
| [Litlyx](<https://litlyx.com>) | Analytics | User-supplied JSON endpoint |
| [LittleLink](<https://littlelink.io/>) | Analytics | User-supplied JSON endpoint |
| [Live Helper Chat](<https://livehelperchat.com/>) | Communication | User-supplied JSON endpoint |
| [Livebook](<https://livebook.dev>) | Productivity | User-supplied JSON endpoint |
| [Liwan](<https://liwan.dev/>) | Analytics | User-supplied JSON endpoint |
| [Loomio](<https://www.loomio.org/>) | Communication | User-supplied JSON endpoint |
| [Lowdefy](<https://www.lowdefy.com/>) | Development | User-supplied JSON endpoint |
| [Lura](<https://luraproject.org/>) | Development | User-supplied JSON endpoint |
| [Lychee](<https://lycheeorg.github.io/>) | Design | User-supplied JSON endpoint |
| [Mafl](<https://mafl.hywax.space/>) | Analytics | User-supplied JSON endpoint |
| [Magento Open Source](<https://business.adobe.com/products/magento/magento-commerce.html>) | Commerce | User-supplied JSON endpoint |
| [Mailman](<https://www.list.org/>) | Communication | User-supplied JSON endpoint |
| [Manage My Damn Life](<https://intri.in/manage-my-damn-life/>) | Scheduling | User-supplied JSON endpoint |
| [Manifest](<https://manifest.build>) | Development | User-supplied JSON endpoint |
| [MantisBT](<https://www.mantisbt.org/>) | Projects | User-supplied JSON endpoint |
| [Many Notes](<https://github.com/brufdev/many-notes>) | Productivity | User-supplied JSON endpoint |
| [Marmot](<https://marmotdata.io>) | Productivity | User-supplied JSON endpoint |
| [Mastodon](<https://joinmastodon.org/>) | Communication | User-supplied JSON endpoint |
| [Mataroa](<https://mataroa.blog/>) | Publishing | User-supplied JSON endpoint |
| [Matchering](<https://github.com/sergree/matchering>) | Automation | User-supplied JSON endpoint |
| [Mathesar](<https://mathesar.org/>) | Analytics | User-supplied JSON endpoint |
| [Matomo](<https://matomo.org/>) | Analytics | User-supplied JSON endpoint |
| [Mautic](<https://www.mautic.org/>) | Communication | User-supplied JSON endpoint |
| [Mayan EDMS](<https://www.mayan-edms.com>) | Productivity | User-supplied JSON endpoint |
| [Mediagoblin](<https://mediagoblin.org>) | Design | User-supplied JSON endpoint |
| [Mediawiki](<https://www.mediawiki.org/wiki/MediaWiki>) | Productivity | User-supplied JSON endpoint |
| [Medusa](<https://github.com/pymedusa/Medusa>) | Design | User-supplied JSON endpoint |
| [MedusaJs](<https://medusajs.com/>) | Commerce | User-supplied JSON endpoint |
| [Meetable](<https://events.indieweb.org>) | Forms | User-supplied JSON endpoint |
| [memEx](<https://memex-app.shibao.dev>) | Productivity | User-supplied JSON endpoint |
| [Memos](<https://usememos.com/>) | Productivity | User-supplied JSON endpoint |
| [Memtly](<https://docs.memtly.com/>) | Design | User-supplied JSON endpoint |
| [Metabase](<https://metabase.com/>) | Analytics | User-supplied JSON endpoint |
| [MeTube](<https://github.com/alexta69/metube>) | Design | User-supplied JSON endpoint |
| [Middleware](<https://middlewarehq.com/>) | Analytics | User-supplied JSON endpoint |
| [mikochi](<https://github.com/zer0tonin/Mikochi>) | Files | User-supplied JSON endpoint |
| [Mindwendel](<https://www.mindwendel.com/>) | Projects | User-supplied JSON endpoint |
| [minimal-git-server](<https://github.com/mcarbonne/minimal-git-server>) | Projects | User-supplied JSON endpoint |
| [miniserve](<https://github.com/svenstaro/miniserve>) | Files | User-supplied JSON endpoint |
| [MintHCM](<https://minthcm.org/>) | Business | User-supplied JSON endpoint |
| [MiroTalk C2C](<https://c2c.mirotalk.com>) | Meetings | User-supplied JSON endpoint |
| [MiroTalk P2P](<https://p2p.mirotalk.com>) | Meetings | User-supplied JSON endpoint |
| [MiroTalk SFU](<https://sfu.mirotalk.com>) | Meetings | User-supplied JSON endpoint |
| [Misago](<https://misago-project.org/>) | Communication | User-supplied JSON endpoint |
| [Misskey](<https://misskey.io/>) | Communication | User-supplied JSON endpoint |
| [MKVPriority](<https://github.com/kennethsible/mkvpriority>) | Design | User-supplied JSON endpoint |
| [mlmmj](<https://mlmmj.org/>) | Communication | User-supplied JSON endpoint |
| [Mobilizon](<https://mobilizon.org>) | Forms | User-supplied JSON endpoint |
| [MODX](<https://modx.com/>) | Publishing | User-supplied JSON endpoint |
| [Moodle](<https://moodle.org/>) | Learning | User-supplied JSON endpoint |
| [motion.tools (Antragsgrün)](<https://motion.tools/>) | Meetings | User-supplied JSON endpoint |
| [Movim](<https://movim.eu/>) | Communication | User-supplied JSON endpoint |
| [Mumble](<https://wiki.mumble.info/wiki/Main_Page>) | Communication | User-supplied JSON endpoint |
| [MyBB](<https://mybb.com/>) | Communication | User-supplied JSON endpoint |
| [Mybucks.online](<https://mybucks.online>) | Business | User-supplied JSON endpoint |
| [MyFin Budget](<https://myfinbudget.com>) | Business | User-supplied JSON endpoint |
| [Mylar3](<https://mylar.nerdfirehurricane.com/>) | Automation | User-supplied JSON endpoint |
| [myTinyTodo](<https://www.mytinytodo.net/>) | Projects | User-supplied JSON endpoint |
| [nefarious](<https://lardbit.github.io/nefarious/>) | Design | User-supplied JSON endpoint |
| [NeonLink](<https://github.com/AlexSciFier/neonlink>) | Productivity | User-supplied JSON endpoint |
| [Neos](<https://www.neos.io>) | Publishing | User-supplied JSON endpoint |
| [Netron](<https://netron.app/>) | Analytics | User-supplied JSON endpoint |
| [Neverkin](<https://neverkin.com/>) | Productivity | User-supplied JSON endpoint |
| [Nextcloud](<https://nextcloud.com/>) | Files | User-supplied JSON endpoint |
| [Nextcloud Memories](<https://memories.gallery/>) | Design | User-supplied JSON endpoint |
| [Nimbus](<https://nimbus.turboot.com/>) | Analytics | User-supplied JSON endpoint |
| [NodeBB](<https://nodebb.org/>) | Communication | User-supplied JSON endpoint |
| [Nona](<https://nonaconfig.com>) | Development | User-supplied JSON endpoint |
| [Noosfero](<https://gitlab.com/noosfero/noosfero>) | Publishing | User-supplied JSON endpoint |
| [Note Mark](<https://notemark.docs.enchantedcode.co.uk/>) | Productivity | User-supplied JSON endpoint |
| [NoteDiscovery](<https://www.notediscovery.com/>) | Productivity | User-supplied JSON endpoint |
| [Notifo](<https://github.com/notifo-io/notifo>) | Communication | User-supplied JSON endpoint |
| [Novu](<https://novu.co/>) | Communication | User-supplied JSON endpoint |
| [ntfy](<https://ntfy.sh/>) | Communication | User-supplied JSON endpoint |
| [Nullboard](<https://github.com/apankrat/nullboard>) | Projects | User-supplied JSON endpoint |
| [OctoBot](<https://www.octobot.cloud/>) | Business | User-supplied JSON endpoint |
| [Ocular](<https://simonwep.github.io/ocular/>) | Business | User-supplied JSON endpoint |
| [Odoo](<https://www.odoo.com>) | Business | User-supplied JSON endpoint |
| [OFBiz](<https://ofbiz.apache.org/>) | Business | User-supplied JSON endpoint |
| [Offen](<https://www.offen.dev/>) | Analytics | User-supplied JSON endpoint |
| [OliveTin](<https://www.olivetin.app/>) | Automation | User-supplied JSON endpoint |
| [Ombi](<https://ombi.io/>) | Design | User-supplied JSON endpoint |
| [Omeka](<https://omeka.org>) | Publishing | User-supplied JSON endpoint |
| [One Time Secret](<https://docs.onetimesecret.com>) | Communication | User-supplied JSON endpoint |
| [OneDev](<https://onedev.io/>) | Projects | User-supplied JSON endpoint |
| [ONLYOFFICE](<https://helpcenter.onlyoffice.com/faq/server-opensource.aspx>) | Productivity | User-supplied JSON endpoint |
| [Open eClass](<https://www.openeclass.org/>) | Learning | User-supplied JSON endpoint |
| [Open QuarterMaster](<https://openquartermaster.com/>) | Commerce | User-supplied JSON endpoint |
| [Open Source POS](<https://github.com/opensourcepos/opensourcepos>) | Commerce | User-supplied JSON endpoint |
| [OpenBudgeteer](<https://github.com/TheAxelander/OpenBudgeteer>) | Business | User-supplied JSON endpoint |
| [OpenCart](<https://www.opencart.com>) | Commerce | User-supplied JSON endpoint |
| [OpenCloud](<https://docs.opencloud.eu/>) | Files | User-supplied JSON endpoint |
| [OpenHabitTracker](<https://openhabittracker.net>) | Projects | User-supplied JSON endpoint |
| [Openmeetings](<https://openmeetings.apache.org/index.html>) | Productivity | User-supplied JSON endpoint |
| [OpenOLAT](<https://www.openolat.com/?lang=en>) | Learning | User-supplied JSON endpoint |
| [OpenProject](<https://www.openproject.org>) | Projects | User-supplied JSON endpoint |
| [OpenSlides](<https://openslides.com/>) | Meetings | User-supplied JSON endpoint |
| [OpenSSH SFTP server](<https://www.openssh.com/>) | Files | User-supplied JSON endpoint |
| [OpnForm](<https://opnform.com>) | Forms | User-supplied JSON endpoint |
| [OrcaQ](<https://orca-q.com>) | Analytics | User-supplied JSON endpoint |
| [osem](<https://osem.io/>) | Meetings | User-supplied JSON endpoint |
| [OSSN](<https://www.opensource-socialnetwork.org/>) | Communication | User-supplied JSON endpoint |
| [OTOBO](<https://otobo.io/en/>) | Projects | User-supplied JSON endpoint |
| [OTS](<https://ots.fyi/>) | Communication | User-supplied JSON endpoint |
| [Otter Wiki](<https://otterwiki.com/>) | Productivity | User-supplied JSON endpoint |
| [Our Shopping List](<https://codeberg.org/nanawel/our-shopping-list>) | Projects | User-supplied JSON endpoint |
| [Overleaf](<https://www.overleaf.com/>) | Productivity | User-supplied JSON endpoint |
| [ownCloud](<https://owncloud.org/>) | Files | User-supplied JSON endpoint |
| [Paca](<https://paca-ai.org>) | Projects | User-supplied JSON endpoint |
| [Pagure](<https://pagure.io/pagure>) | Projects | User-supplied JSON endpoint |
| [Paperless-ngx](<https://docs.paperless-ngx.com/>) | Productivity | User-supplied JSON endpoint |
| [Papermerge](<https://papermerge.com>) | Productivity | User-supplied JSON endpoint |
| [Papra](<https://papra.app>) | Productivity | User-supplied JSON endpoint |
| [Para](<https://paraio.org>) | Development | User-supplied JSON endpoint |
| [Part-DB](<https://docs.part-db.de/>) | Commerce | User-supplied JSON endpoint |
| [PdfDing](<https://www.pdfding.com>) | Productivity | User-supplied JSON endpoint |
| [Peergos](<https://peergos.org>) | Files | User-supplied JSON endpoint |
| [Personal Management System](<https://volmarg.github.io/>) | Analytics | User-supplied JSON endpoint |
| [Phorge](<https://we.phorge.it/>) | Projects | User-supplied JSON endpoint |
| [Photofield](<https://github.com/SmilyOrg/photofield>) | Design | User-supplied JSON endpoint |
| [PhotoPrism](<https://photoprism.org>) | Design | User-supplied JSON endpoint |
| [Photoview](<https://photoview.github.io/>) | Design | User-supplied JSON endpoint |
| [phpBB](<https://www.phpbb.com/>) | Communication | User-supplied JSON endpoint |
| [phpList](<https://www.phplist.org>) | Communication | User-supplied JSON endpoint |
| [PieFed](<https://join.piefed.social>) | Communication | User-supplied JSON endpoint |
| [PiGallery 2](<https://bpatrik.github.io/pigallery2/>) | Design | User-supplied JSON endpoint |
| [Piwigo](<https://piwigo.org/>) | Design | User-supplied JSON endpoint |
| [PixelFed](<https://pixelfed.social>) | Communication | User-supplied JSON endpoint |
| [Plainpad](<https://plainpad.org>) | Productivity | User-supplied JSON endpoint |
| [Plane](<https://plane.so>) | Projects | User-supplied JSON endpoint |
| [Plausible Analytics](<https://plausible.io/>) | Analytics | User-supplied JSON endpoint |
| [Pleroma](<https://pleroma.social>) | Communication | User-supplied JSON endpoint |
| [Plone](<https://plone.org/>) | Publishing | User-supplied JSON endpoint |
| [plugNmeet](<https://www.plugnmeet.org/>) | Meetings | User-supplied JSON endpoint |
| [plumio](<https://plumio.app/>) | Productivity | User-supplied JSON endpoint |
| [PluXml](<https://pluxml.org>) | Publishing | User-supplied JSON endpoint |
| [PmWiki](<https://www.pmwiki.org>) | Productivity | User-supplied JSON endpoint |
| [PocketBase](<https://pocketbase.io/>) | Development | User-supplied JSON endpoint |
| [PodFetch](<https://samtv12345.github.io/PodFetch>) | Design | User-supplied JSON endpoint |
| [portkey](<https://portkey.page>) | Analytics | User-supplied JSON endpoint |
| [PostHog](<https://posthog.com>) | Analytics | User-supplied JSON endpoint |
| [Postorius](<https://docs.mailman3.org/projects/postorius/en/latest/>) | Communication | User-supplied JSON endpoint |
| [PrestaShop](<https://www.prestashop.com/>) | Commerce | User-supplied JSON endpoint |
| [pretalx](<https://pretalx.org>) | Meetings | User-supplied JSON endpoint |
| [Pretix](<https://pretix.eu/>) | Commerce | User-supplied JSON endpoint |
| [Prisme Analytics](<https://www.prismeanalytics.com>) | Analytics | User-supplied JSON endpoint |
| [ProjeQtOr](<https://www.projeqtor.org/>) | Projects | User-supplied JSON endpoint |
| [Publify](<https://publify.github.io/>) | Publishing | User-supplied JSON endpoint |
| [PushBits](<https://github.com/pushbits/server>) | Communication | User-supplied JSON endpoint |
| [Pushword](<https://pushword.piedweb.com>) | Publishing | User-supplied JSON endpoint |
| [Puter](<https://puter.com/>) | Files | User-supplied JSON endpoint |
| [Pydio](<https://pydio.com/>) | Files | User-supplied JSON endpoint |
| [pyLoad](<https://pyload.net/>) | Automation | User-supplied JSON endpoint |
| [QloApps](<https://qloapps.com/>) | Scheduling | User-supplied JSON endpoint |
| [qpixel](<https://codidact.com/>) | Communication | User-supplied JSON endpoint |
| [QST](<https://qstonline.org>) | Learning | User-supplied JSON endpoint |
| [Radarr](<https://radarr.video/>) | Design | User-supplied JSON endpoint |
| [Radicale](<https://radicale.org/>) | Scheduling | User-supplied JSON endpoint |
| [Rallly](<https://rallly.co>) | Scheduling | User-supplied JSON endpoint |
| [Raneto](<https://raneto.com/>) | Productivity | User-supplied JSON endpoint |
| [RapidForge](<https://rapidforge.io/>) | Development | User-supplied JSON endpoint |
| [Ratelog](<https://ratelog.org>) | Design | User-supplied JSON endpoint |
| [Readeck](<https://readeck.org/en/>) | Productivity | User-supplied JSON endpoint |
| [REDAXO](<https://www.redaxo.org>) | Publishing | User-supplied JSON endpoint |
| [Redmine](<https://www.redmine.org/>) | Projects | User-supplied JSON endpoint |
| [REI3](<https://rei3.de/home_en/>) | Business | User-supplied JSON endpoint |
| [RELATE](<https://documen.tician.de/relate/>) | Learning | User-supplied JSON endpoint |
| [Relaticle](<https://relaticle.com>) | Business | User-supplied JSON endpoint |
| [remark42](<https://remark42.com/>) | Communication | User-supplied JSON endpoint |
| [Request Inbox](<https://request-inbox.com/>) | Development | User-supplied JSON endpoint |
| [Request Tracker](<https://www.bestpractical.com/rt/>) | Projects | User-supplied JSON endpoint |
| [ResourceSpace](<https://www.resourcespace.com>) | Files | User-supplied JSON endpoint |
| [RetroShare](<https://retroshare.cc>) | Communication | User-supplied JSON endpoint |
| [Review Board](<https://www.reviewboard.org/>) | Projects | User-supplied JSON endpoint |
| [RhodeCode](<https://rhodecode.com/>) | Projects | User-supplied JSON endpoint |
| [Rocket.Chat](<https://rocket.chat/>) | Communication | User-supplied JSON endpoint |
| [RosarioSIS](<https://www.rosariosis.org/>) | Learning | User-supplied JSON endpoint |
| [Roundcube](<https://roundcube.net>) | Communication | User-supplied JSON endpoint |
| [Roundup Issue Tracker](<https://www.roundup-tracker.org/>) | Projects | User-supplied JSON endpoint |
| [RStudio Server](<https://www.rstudio.com/products/rstudio/#Server>) | Development | User-supplied JSON endpoint |
| [Rukovoditel](<https://www.rukovoditel.net/>) | Projects | User-supplied JSON endpoint |
| [Rustrak](<https://rustrak.github.io/rustrak/>) | Projects | User-supplied JSON endpoint |
| [Rybbit](<https://rybbit.com/>) | Analytics | User-supplied JSON endpoint |
| [ryot](<https://github.com/ignisda/ryot>) | Analytics | User-supplied JSON endpoint |
| [s-cart](<https://s-cart.org/>) | Commerce | User-supplied JSON endpoint |
| [s3-orchestrator](<https://s3-orchestrator.munchbox.cc>) | Files | User-supplied JSON endpoint |
| [SabreDAV](<https://sabre.io/>) | Scheduling | User-supplied JSON endpoint |
| [Saleor](<https://saleor.io>) | Commerce | User-supplied JSON endpoint |
| [Saltcorn](<https://saltcorn.com/>) | Development | User-supplied JSON endpoint |
| [SAMA](<https://samacloud.io>) | Communication | User-supplied JSON endpoint |
| [Samba](<https://www.samba.org/>) | Files | User-supplied JSON endpoint |
| [Schleuder](<https://schleuder.nadir.org/>) | Communication | User-supplied JSON endpoint |
| [SCM Manager](<https://www.scm-manager.org/>) | Projects | User-supplied JSON endpoint |
| [Scoold](<https://scoold.com>) | Communication | User-supplied JSON endpoint |
| [Screego](<https://screego.net>) | Communication | User-supplied JSON endpoint |
| [Seafile](<https://www.seafile.com/en/home/>) | Files | User-supplied JSON endpoint |
| [Seatsurfing](<https://seatsurfing.app/>) | Scheduling | User-supplied JSON endpoint |
| [SeaweedFS](<https://github.com/seaweedfs/seaweedfs>) | Files | User-supplied JSON endpoint |
| [SeedDMS](<https://www.seeddms.org>) | Productivity | User-supplied JSON endpoint |
| [Seerr](<https://github.com/seerr-team/seerr>) | Design | User-supplied JSON endpoint |
| [Serendipity](<https://docs.s9y.org/>) | Publishing | User-supplied JSON endpoint |
| [Servas](<https://github.com/beromir/Servas>) | Productivity | User-supplied JSON endpoint |
| [Shaarli](<https://github.com/shaarli/Shaarli>) | Productivity | User-supplied JSON endpoint |
| [Shaper](<https://taleshape.com/shaper/docs>) | Analytics | User-supplied JSON endpoint |
| [Shhh](<https://github.com/smallwat3r/shhh>) | Communication | User-supplied JSON endpoint |
| [Shiori](<https://github.com/go-shiori/shiori>) | Productivity | User-supplied JSON endpoint |
| [SHKeeper](<https://shkeeper.io/>) | Business | User-supplied JSON endpoint |
| [Shopware Community Edition](<https://www.shopware.com/en/community/community-edition/>) | Commerce | User-supplied JSON endpoint |
| [Signature PDF](<https://github.com/24eme/signaturepdf>) | Productivity | User-supplied JSON endpoint |
| [SilverBullet](<https://silverbullet.md/>) | Productivity | User-supplied JSON endpoint |
| [SilverStripe](<https://www.silverstripe.org>) | Publishing | User-supplied JSON endpoint |
| [Simple Machines Forum](<https://www.simplemachines.org/>) | Communication | User-supplied JSON endpoint |
| [SimpleDMS](<https://simpledms.eu>) | Productivity | User-supplied JSON endpoint |
| [SimpleX Chat](<https://github.com/simplex-chat/simplex-chat>) | Communication | User-supplied JSON endpoint |
| [SiYuan](<https://b3log.org/siyuan/>) | Productivity | User-supplied JSON endpoint |
| [Slash](<https://github.com/yourselfhosted/slash>) | Productivity | User-supplied JSON endpoint |
| [slcl](<https://codeberg.org/xavidcr/slcl>) | Files | User-supplied JSON endpoint |
| [Smederee](<https://smeder.ee>) | Projects | User-supplied JSON endpoint |
| [SnapOtter](<https://snapotter.com>) | Productivity | User-supplied JSON endpoint |
| [SnappyMail](<https://github.com/the-djmaze/snappymail>) | Communication | User-supplied JSON endpoint |
| [Socialhome](<https://socialhome.network>) | Communication | User-supplied JSON endpoint |
| [SOGo](<https://www.sogo.nu/>) | Productivity | User-supplied JSON endpoint |
| [SolidInvoice](<https://solidinvoice.co>) | Business | User-supplied JSON endpoint |
| [solidtime](<https://www.solidtime.io>) | Projects | User-supplied JSON endpoint |
| [Solidus](<https://solidus.io/>) | Commerce | User-supplied JSON endpoint |
| [Sonarr](<https://sonarr.tv/>) | Design | User-supplied JSON endpoint |
| [Sourcehut](<https://sourcehut.org/>) | Projects | User-supplied JSON endpoint |
| [Spectrum 2](<https://spectrum.im/>) | Communication | User-supplied JSON endpoint |
| [SPIP](<https://www.spip.net/fr>) | Publishing | User-supplied JSON endpoint |
| [SPIS](<https://github.com/gbbirkisson/spis>) | Design | User-supplied JSON endpoint |
| [Spoolman](<https://github.com/Donkie/Spoolman>) | Commerce | User-supplied JSON endpoint |
| [Spree Commerce](<https://spreecommerce.org>) | Commerce | User-supplied JSON endpoint |
| [SQLPage](<https://sql-page.com>) | Development | User-supplied JSON endpoint |
| [Squidex](<https://squidex.io>) | Publishing | User-supplied JSON endpoint |
| [SquirrelMail](<https://squirrelmail.org>) | Communication | User-supplied JSON endpoint |
| [StackRender](<https://stackrender.io/>) | Analytics | User-supplied JSON endpoint |
| [StackStorm](<https://stackstorm.com>) | Automation | User-supplied JSON endpoint |
| [Standard Notes](<https://docs.standardnotes.com/self-hosting/getting-started>) | Productivity | User-supplied JSON endpoint |
| [Starbase 80](<https://github.com/notclickable-jordan/starbase-80>) | Analytics | User-supplied JSON endpoint |
| [Stirling-PDF](<https://github.com/Stirling-Tools/Stirling-PDF>) | Productivity | User-supplied JSON endpoint |
| [Stoat](<https://stoat.chat/>) | Communication | User-supplied JSON endpoint |
| [Strapi](<https://strapi.io/>) | Publishing | User-supplied JSON endpoint |
| [SuiteCRM](<https://suitecrm.com>) | Business | User-supplied JSON endpoint |
| [Super Productivity](<https://super-productivity.com>) | Projects | User-supplied JSON endpoint |
| [Sure](<https://github.com/we-promise/sure>) | Business | User-supplied JSON endpoint |
| [Surfer](<https://git.cloudron.io/cloudron/surfer>) | Files | User-supplied JSON endpoint |
| [Svix](<https://svix.com>) | Development | User-supplied JSON endpoint |
| [Swetrix](<https://swetrix.com/>) | Analytics | User-supplied JSON endpoint |
| [Sylius](<https://sylius.com>) | Commerce | User-supplied JSON endpoint |
| [Sympa](<https://www.sympa.community/>) | Communication | User-supplied JSON endpoint |
| [Synapse](<https://element-hq.github.io/synapse/latest/index.html>) | Communication | User-supplied JSON endpoint |
| [Sync-in](<https://sync-in.com>) | Files | User-supplied JSON endpoint |
| [SyncMarks](<https://codeberg.org/Offerel/SyncMarks-Webapp>) | Productivity | User-supplied JSON endpoint |
| [Syncthing](<https://syncthing.net/>) | Files | User-supplied JSON endpoint |
| [TagSpaces](<https://www.tagspaces.org/>) | Files | User-supplied JSON endpoint |
| [Taiga](<https://www.taiga.io/>) | Projects | User-supplied JSON endpoint |
| [Talkyard](<https://www.talkyard.io/>) | Communication | User-supplied JSON endpoint |
| [Task Keeper](<https://github.com/nymanjens/piga>) | Projects | User-supplied JSON endpoint |
| [Tasks.md](<https://github.com/BaldissaraMatheus/Tasks.md>) | Projects | User-supplied JSON endpoint |
| [Taskwarrior](<https://taskwarrior.org/>) | Projects | User-supplied JSON endpoint |
| [TeamMapper](<https://github.com/b310-digital/teammapper>) | Productivity | User-supplied JSON endpoint |
| [Tellor](<https://tellor.cc/>) | Projects | User-supplied JSON endpoint |
| [Textpattern](<https://textpattern.com/>) | Publishing | User-supplied JSON endpoint |
| [Thelia](<https://thelia.net/>) | Commerce | User-supplied JSON endpoint |
| [theme.park](<https://theme-park.dev/>) | Productivity | User-supplied JSON endpoint |
| [This week in past](<https://github.com/RouHim/this-week-in-past>) | Design | User-supplied JSON endpoint |
| [TiddlyWiki](<https://tiddlywiki.com/>) | Productivity | User-supplied JSON endpoint |
| [Tiki](<https://tiki.org/HomePage>) | Productivity | User-supplied JSON endpoint |
| [Tiledesk](<https://tiledesk.com>) | Communication | User-supplied JSON endpoint |
| [TimeTagger](<https://timetagger.app>) | Projects | User-supplied JSON endpoint |
| [TimeTracker](<https://timetracker.drytrix.com/>) | Projects | User-supplied JSON endpoint |
| [Tine](<https://www.tine-groupware.de/>) | Productivity | User-supplied JSON endpoint |
| [Tinode](<https://github.com/tinode>) | Communication | User-supplied JSON endpoint |
| [Tiny File Manager](<https://tinyfilemanager.github.io>) | Files | User-supplied JSON endpoint |
| [Titra](<https://titra.io/>) | Projects | User-supplied JSON endpoint |
| [Tolgee](<https://tolgee.io>) | Development | User-supplied JSON endpoint |
| [ToolJet](<https://tooljet.io/>) | Development | User-supplied JSON endpoint |
| [Tox](<https://tox.chat/>) | Communication | User-supplied JSON endpoint |
| [Trac](<https://trac.edgewall.org/>) | Projects | User-supplied JSON endpoint |
| [Tracim](<https://github.com/tracim/tracim>) | Productivity | User-supplied JSON endpoint |
| [Tracks](<https://www.getontracks.org/>) | Projects | User-supplied JSON endpoint |
| [Traduora](<https://traduora.co>) | Development | User-supplied JSON endpoint |
| [Traggo](<https://traggo.net/>) | Projects | User-supplied JSON endpoint |
| [TrailBase](<https://trailbase.io/>) | Development | User-supplied JSON endpoint |
| [Traq](<https://traq.io/>) | Projects | User-supplied JSON endpoint |
| [TriliumNext Notes](<https://github.com/TriliumNext/Trilium>) | Productivity | User-supplied JSON endpoint |
| [Tryton](<https://www.tryton.org/>) | Business | User-supplied JSON endpoint |
| [tududi](<https://tududi.com/>) | Projects | User-supplied JSON endpoint |
| [Tuleap](<https://www.tuleap.org/>) | Projects | User-supplied JSON endpoint |
| [Turtl](<https://turtl.it/>) | Productivity | User-supplied JSON endpoint |
| [Tuwunel](<https://tuwunel.chat>) | Communication | User-supplied JSON endpoint |
| [Twenty](<https://twenty.com>) | Business | User-supplied JSON endpoint |
| [Tyk](<https://tyk.io>) | Development | User-supplied JSON endpoint |
| [Typebot](<https://typebot.io>) | Communication | User-supplied JSON endpoint |
| [Typemill](<https://typemill.net/>) | Publishing | User-supplied JSON endpoint |
| [TYPO3](<https://typo3.org/>) | Publishing | User-supplied JSON endpoint |
| [Umami](<https://umami.is/>) | Analytics | User-supplied JSON endpoint |
| [Umbraco](<https://umbraco.com/>) | Publishing | User-supplied JSON endpoint |
| [Unison](<https://www.cis.upenn.edu/~bcpierce/unison/>) | Files | User-supplied JSON endpoint |
| [Vendure](<https://www.vendure.io>) | Commerce | User-supplied JSON endpoint |
| [Vikunja](<https://vikunja.io/>) | Projects | User-supplied JSON endpoint |
| [VoucherVault](<https://github.com/l4rm4nd/VoucherVault>) | Business | User-supplied JSON endpoint |
| [Vvveb CMS](<https://www.vvveb.com>) | Publishing | User-supplied JSON endpoint |
| [W](<https://w.club1.fr>) | Productivity | User-supplied JSON endpoint |
| [WackoWiki](<https://wackowiki.org/>) | Productivity | User-supplied JSON endpoint |
| [Wagtail](<https://wagtail.io/>) | Publishing | User-supplied JSON endpoint |
| [Wakapi](<https://wakapi.dev/>) | Projects | User-supplied JSON endpoint |
| [Wallos](<https://wallosapp.com>) | Business | User-supplied JSON endpoint |
| [Watcharr](<https://github.com/sbondCo/Watcharr>) | Design | User-supplied JSON endpoint |
| [WBO](<https://github.com/lovasoa/whitebophir>) | Communication | User-supplied JSON endpoint |
| [WebHook Tester](<https://github.com/tarampampam/webhook-tester>) | Development | User-supplied JSON endpoint |
| [Weblate](<https://weblate.org>) | Development | User-supplied JSON endpoint |
| [Wekan](<https://wekan.github.io/>) | Projects | User-supplied JSON endpoint |
| [Wiki-Go](<https://leomoon.com/downloads/web-apps/wiki-go/>) | Productivity | User-supplied JSON endpoint |
| [Wiki.js](<https://js.wiki/>) | Productivity | User-supplied JSON endpoint |
| [WikiDocs](<https://www.wikidocs.app/>) | Productivity | User-supplied JSON endpoint |
| [WiKiss](<https://wikiss.tuxfamily.org/>) | Productivity | User-supplied JSON endpoint |
| [Will Be Done](<https://will-be-done.app/>) | Projects | User-supplied JSON endpoint |
| [WinterCMS](<https://wintercms.com/>) | Publishing | User-supplied JSON endpoint |
| [WonderCMS](<https://www.wondercms.com>) | Publishing | User-supplied JSON endpoint |
| [WordPress](<https://wordpress.org/>) | Publishing | User-supplied JSON endpoint |
| [WriteFreely](<https://writefreely.org>) | Publishing | User-supplied JSON endpoint |
| [Writing](<https://josephernest.github.io/writing/>) | Productivity | User-supplied JSON endpoint |
| [WYGIWYH](<https://github.com/eitchtee/WYGIWYH>) | Business | User-supplied JSON endpoint |
| [Xandikos](<https://github.com/jelmer/xandikos>) | Scheduling | User-supplied JSON endpoint |
| [XWiki](<https://www.xwiki.org>) | Productivity | User-supplied JSON endpoint |
| [YAFFA](<https://www.yaffa.cc>) | Business | User-supplied JSON endpoint |
| [yarn.social](<https://yarn.social>) | Communication | User-supplied JSON endpoint |
| [ydl_api_ng](<https://github.com/Totonyus/ydl_api_ng>) | Design | User-supplied JSON endpoint |
| [YoutubeDL-Server](<https://github.com/nbr23/youtube-dl-server>) | Design | User-supplied JSON endpoint |
| [Zammad](<https://zammad.org/>) | Projects | User-supplied JSON endpoint |
| [Zenko CloudServer](<https://www.zenko.io/cloudserver>) | Files | User-supplied JSON endpoint |
| [Zenphoto](<https://www.zenphoto.org/>) | Design | User-supplied JSON endpoint |
| [ZenTao](<https://www.zentao.pm/>) | Projects | User-supplied JSON endpoint |
| [Ziit](<https://ziit.app>) | Projects | User-supplied JSON endpoint |
| [Zim](<https://zim-wiki.org/>) | Productivity | User-supplied JSON endpoint |
| [Zimbra Collaboration](<https://www.zimbra.com/>) | Productivity | User-supplied JSON endpoint |
| [ZOT OCI Registry](<https://zotregistry.dev>) | Files | User-supplied JSON endpoint |
| [Zulip](<https://zulip.org>) | Communication | User-supplied JSON endpoint |
| [µTask](<https://github.com/ovh/utask>) | Automation | User-supplied JSON endpoint |

Directory names, categories and links are adapted from [Awesome Selfhosted](https://github.com/awesome-selfhosted/awesome-selfhosted) by its [contributors](https://github.com/awesome-selfhosted/awesome-selfhosted-data/blob/master/AUTHORS). This inventory is shared under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
