// The rail owns focus and dismissal. Choices only change the workspace when activated.
function renderRailChoices(group, ui) {
  const route = (label, icon, destination = label) =>
    ui.item(label, icon, () => ui.go(destination));
  switch (group) {
    case 'Briq':
      ui.item('New','draft',ui.newChat);
      ui.item('Search','find',ui.search);
      route('Home', 'home');
      route('Space', 'folder', 'Recent');
      route('Mail', 'mail', 'Email');
      route('Messages', 'message');
      route('Calendar', 'calendar');
      route('Meetings', 'video');
      break;
    case 'New': {
      ui.item('Tab','globe',ui.newTab);
      const original = $('new-menu');
      const addOption = button => {
        const type = button.dataset.createType;
        const label = type==='Scout' ? 'Chat' : type==='Folder' ? 'Folder' : types[type][1];
        const icon = type==='Scout' ? 'draft' : types[type][0];
        const row = ui.item(label,icon,()=>button.click());
        row.dataset.navCreate=type;
        row.removeAttribute('title');
        if(types[type])warmOfficeOnIntent(row,{type});
      };
      for(const type of ['Scout','Folder','Doc','Slide','Sheet','Chart','Note','Form','Drawing']){
        addOption(original.querySelector('[data-create-type="'+type+'"]'));
      }
      ui.item('Import','import',()=>chooseWorkspaceImport());
      break;
    }
    case 'Search':
      ui.item('Search', 'find', ui.search);
      break;
    case 'Home': {
      const menu=ui.disclosure('New','plus');
      const chat=menu.item('Chat','draft',()=>openScoutHome());
      chat.parentElement.classList.add('sidebar-create-menu');
      menu.item('Folder','folder',async()=>{
        const name=(await workspacePrompt('New folder name'))?.trim();
        if(name)save([...files,{...create('Folder',name),parent:null}]);
      });
      return renderHomeNavigation(ui);
    }
    case 'Space': return renderSpaceNavigation(ui, true);
    case 'Mail': return renderMailNavigation(ui);
    case 'Messages': return renderMessagesNavigation(ui);
    case 'Calendar': return renderCalendarNavigation(ui);
    case 'Meetings': return renderMeetingsNavigation(ui);
  }
}

// Both Mail navigation surfaces use the same routes and account selection.
function renderMailNavigation(ui) {
  const selection = getMailSelection();
  const insideMail = !activeEditor && !folder && view === 'Email';
  const provider = insideMail ? selection.provider : null;
  const compose = ui.item('New', 'plus', composeMail);
  compose.dataset.mailAction = 'compose';
  const inboxes = ui.disclosure('All inboxes', 'mail');
  const yahooIcon='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#6001d2"/><path d="M3 7h4l2 5 3-5h4L8 21H4l3-6zm15-4h4l-4 11h-3zm-3 13h4l-1 4h-4z" fill="white"/></svg>');
  for(const [id,label,logo] of [
    ['gmail','Gmail',workspaceAppIcons['mail.google.com']],
    ['outlook','Outlook',workspaceAppIcons['outlook.cloud.microsoft']],
    ['yahoo','Yahoo Mail',yahooIcon]
  ]){
    const box=inboxes.checkbox(label,logo,!hiddenMailProviders.has(id),checked=>{
      if(checked)hiddenMailProviders.delete(id);else hiddenMailProviders.add(id);
      workspaceStorage.setItem('briq.hiddenMailProviders',JSON.stringify([...hiddenMailProviders]));
      for(const input of document.querySelectorAll('input[data-mail-provider]')){
        if(input.dataset.mailProvider===id)input.checked=checked;
      }
      if(insideMail)openMailFolder(selection.folder);
    });
    box.dataset.mailProvider=id;
    box.closest('details').classList.add('mail-inboxes');
  }
  const connect = inboxes.item('Connect email', 'plug', openMailConnections);
  connect.hidden = true;
  const folders = [
    ['inbox','Inbox','mail'], ['pinned','Pinned','pin'], ['starred','Starred','star'], ['drafts','Drafts','draft'],
    ['sent','Sent','sentMail'], ['scheduled','Scheduled','scheduledMail'],
    ['spam','Spam','spamMail'], ['trash','Trash','trash'], ['all','All mail','mail'],
    ['shared','Shared','link'], ['archive','Archived','archive']
  ];
  for (const [key, label, icon] of folders) {
    const selected = insideMail && selection.folder === key || key === 'drafts' && view === 'Drafts' && !activeEditor && !folder;
    const row = ui.item(label, icon, () => openMailFolder(key, provider), selected);
    if (key === 'inbox') row.classList.add('mail-inbox-folder');
    if (key === 'spam') row.classList.add('mail-library-start');
  }

  const tagKey = 'briq.mail.tags';
  const readTags = () => JSON.parse(workspaceStorage.getItem(tagKey) || '[]');
  const tags = ui.item('Tags', 'tag', async () => {
    const name = (await workspacePrompt('New mail tag'))?.trim();
    if (!name) return;
    const names = readTags();
    if (!names.some(tag => tag.toLowerCase() === name.toLowerCase())) {
      workspaceStorage.setItem(tagKey, JSON.stringify([...names, name]));
      window.dispatchEvent(new CustomEvent('section-navigation-changed', {detail:'Mail'}));
    }
  });
  tags.ariaLabel = tags.title = 'Add mail tag';
  tags.classList.add('mail-tags-action');
  tags.append(outlineIcon('plus'));
  for (const tag of readTags()) {
    const item = element('div', tag, 'mail-tag-name');
    tags.parentElement.append(item);
  }

  // Only the surface that requested account names may receive the results.
  getMailAccounts().then(accounts => {
    if (!connect.isConnected) return;
    connect.hidden = !accounts.some(account => account.configured && !account.error && (!account.connected || account.provider === 'gmail'));
    let previous = connect;
    for (const account of accounts.filter(item => item.connected)) {
      const name = account.email || account.name || cloudApps[account.provider];
      const selected = insideMail && selection.folder === 'inbox' && provider === account.provider && selection.connection === (account.connectionId || null);
      const entry = inboxes.item(name, 'mail', () => openMailFolder('inbox', account.provider, null, account.connectionId || null), selected);
      entry.dataset.mailAccount = account.connectionId || account.provider;
      previous.after(entry);
      previous = entry;
    }
  }).catch(() => {});
}


function confirmMailboxConnection(id, name, src, additional) {
  showAppConfirmation('Connect ' + name, name, src, () => {
    const connect = () => location.assign(cloudEndpoint(id, additional ? 'connect?add=1' : 'connect'));
    if (closeEditor(connect)) connect();
  }, openMailConnections);
}

function showAppConfirmation(title, name, src, onContinue, onBack) {
  const {dialog,body} = mailDialog(title);
  body.classList.add('mailbox-confirm');
  const logos = element('div','','mailbox-brand-pair');
  const brand = element('img');
  brand.src = 'vendor/briq-mark.svg';
  brand.alt = 'Briq';
  const dots = element('span','•••');
  dots.setAttribute('aria-hidden','true');
  const provider = element('img');
  provider.src = src;
  provider.alt = name;
  logos.append(brand,dots,provider);
  const proceed = button('Continue to ' + name, () => {
    dialog.close();
    onContinue();
  }, 'primary');
  body.append(logos,proceed,button('Back',onBack || (() => dialog.close()),'mailbox-back'));
  proceed.focus();
}

async function openMailConnections() {
  const {dialog, body} = mailDialog('Connect email');
  body.classList.add('mailbox-picker');
  const status = element('p', '');
  status.setAttribute('role', 'status');
  const providers = [
    ['gmail', 'Gmail', 'Email and follow-ups', workspaceAppIcons['mail.google.com']],
    ['icloud', 'iCloud Mail', 'Mail for your Apple account', 'vendor/mail/icloud.jpeg'],
    ['yahoo', 'Yahoo Mail', 'Your Yahoo inbox and folders', 'vendor/mail/yahoo.jpeg'],
    ['outlook', 'Outlook', 'Email and calendar', workspaceAppIcons['outlook.cloud.microsoft']],
    ['proton', 'Proton Mail', 'Privacy-focused email', 'vendor/mail/proton.jpeg']
  ];
  const accounts = getMailAccounts().catch(() => []);
  for (const [id, name, description, src] of providers) {
    const row = button('', async () => {
      const account = (await accounts).find(item => item.provider === id);
      if (!dialog.open || !row.isConnected) return;
      if (account?.connected) return;
      if (account?.configured && !account.error) {
        confirmMailboxConnection(id,name,src,false);
      } else {
        status.textContent = account?.error ? 'Could not check the ' + name + ' connection.' : name + ' connection is unavailable in this workspace.';
      }
    }, 'mailbox-choice');
    const icon = element('img');
    icon.alt = '';
    icon.src = src;
    const label = element('span', name);
    label.append(element('small', description));
    row.ariaLabel = 'Connect ' + name;
    row.append(icon, label, outlineIcon('plus'));
    body.append(row);
    accounts.then(items => {
      if (row.isConnected && items.some(item => item.provider === id && item.connected)) {
        const account = items.find(item => item.provider === id && item.connected);
        const entries = items.filter(item => item.provider === id && item.connected);
        const group = element('div', '', 'mailbox-group');
        const details = element('div', '', 'mailbox-accounts');
        details.hidden = true;
        const heading = element('span', name, 'mailbox-provider-name');
        heading.append(outlineIcon('chevronDown'));
        label.replaceChildren(heading, element('small', account.email || description));
        row.lastChild.remove();
        row.ariaLabel = name + ' accounts';
        row.setAttribute('aria-expanded','false');
        row.onclick = () => {
          details.hidden = !details.hidden;
          row.setAttribute('aria-expanded', String(!details.hidden));
        };
        const {trigger,panel} = libraryPopup(name + ' options','more');
        const plugin = pluginApps.find(app => app.name === (id === 'outlook' ? 'Microsoft Outlook' : name));
        if (plugin) panel.append(button('View plugin details', () => {
          panel.hidePopover();
          dialog.close();
          openPluginDetail(plugin);
        }));
        panel.append(button('Add account', () => {
          panel.hidePopover();
          confirmMailboxConnection(id,name,src,true);
        }));
        const change = async (action, entry) => {
          try {
            if(action==='disconnect') await accountRequest(id,'disconnect',{connectionId:entry.connectionId});
            if (!body.isConnected) return;
            if (action === 'activate') {
              dialog.close();
              openMailFolder('inbox', id, null, entry.connectionId);
            } else {
              render();
              openMailConnections();
            }
          } catch (error) {status.textContent = error.message;}
        };
        for (const entry of entries) {
          const email = entry.email || name;
          const address = button('', () => change('activate', entry), 'mailbox-address');
          address.append(icon.cloneNode(), element('span', email));
          const accountRow = element('div','','mailbox-account-row');
          const menu = libraryPopup(email + ' options','more');
          accountRow.append(address,menu.trigger,menu.panel);
          details.append(accountRow);
          menu.panel.append(button('Disconnect ' + email, () => {
            menu.panel.hidePopover();
            change('disconnect', entry);
          }));
        }
        details.append(button('Add account', () => confirmMailboxConnection(id,name,src,true), 'mailbox-add'));
        row.replaceWith(group);
        const bar = element('div','','mailbox-provider-bar');
        bar.append(row,trigger,panel);
        group.append(bar,details);
      }
    });
  }
  body.append(status);
}
