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

async function openMailConnections() {
  const {dialog, body} = mailDialog('Connect email');
  const status = element('p', 'Checking email accounts…');
  status.setAttribute('role', 'status');
  body.append(status);
  try {
    const accounts = await getMailAccounts();
    if (!dialog.open || !body.isConnected) return;
    body.replaceChildren();
    if (!accounts.length) body.append(element('p', 'No email providers are available.'));
    for (const provider of mailProviders) {
      const group = accounts.filter(account => account.provider === provider);
      const sample = group[0];
      if (!sample) continue;
      const name = cloudApps[provider];
      const connected = group.filter(account => account.connected);
      const connect = () => {
        const start = () => location.assign(cloudEndpoint(provider, 'connect'));
        dialog.close();
        if (closeEditor(start)) start();
      };
      if (!connected.length) {
        const row = element('div', '', 'settings-provider');
        const label = element('div', name);
        const state = sample.error ? 'Could not check account' : sample.configured ? 'Ready to connect' : 'Server setup required';
        label.append(element('small', state));
        row.append(label);
        if (sample.configured && !sample.error) row.append(button('Connect ' + name, connect));
        body.append(row);
        continue;
      }
      for (const account of connected) {
        const row = element('div', '', 'settings-provider');
        const label = element('div', name);
        label.append(element('small', account.email || 'Connected'));
        const remove = button('Disconnect', async () => {
          remove.disabled = true;
          try {
            await accountRequest(provider, 'disconnect', account.connectionId ? {connectionId: account.connectionId} : {});
            openMailConnections();
          } catch (error) {
            remove.disabled = false;
            label.querySelector('small').textContent = error.message;
          }
        });
        row.append(label, remove);
        body.append(row);
      }
      if (provider === 'gmail' && sample.configured && !sample.error) body.append(button('Connect another Google account', connect));
    }
  } catch {
    if (!dialog.open || !body.isConnected) return;
    status.textContent = 'Email connections could not be loaded.';
  }
  body.append(button('Manage accounts', () => {
    dialog.close();
    openWorkspaceSettings('connections');
  }));
}
