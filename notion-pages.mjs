const api = 'https://api.notion.com/v1';
const version = '2026-12-01';
const idPattern = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

function notionId(value) {
  return typeof value === 'string' && idPattern.test(value) ? value : '';
}
function richText(value) {
  return Array.isArray(value) ? value.map(part => part?.plain_text || '').join('') : '';
}
function pageTitle(page) {
  const properties = page?.properties && typeof page.properties === 'object' ? Object.values(page.properties) : [];
  const title = properties.find(property => property?.type === 'title') || page?.title;
  const text = richText(title?.title || title);
  return text.trim() || page?.name || 'Untitled';
}
function propertyText(property) {
  if (!property || typeof property !== 'object') return '';
  const type = property.type;
  const value = property[type];
  if (type === 'title' || type === 'rich_text') return richText(value);
  if (type === 'number') return value == null ? '' : String(value);
  if (type === 'checkbox') return value ? 'Yes' : 'No';
  if (type === 'url' || type === 'email' || type === 'phone_number') return value || '';
  if (type === 'select' || type === 'status') return value?.name || '';
  if (type === 'multi_select') return Array.isArray(value) ? value.map(item => item.name).filter(Boolean).join(', ') : '';
  if (type === 'date') return value?.start ? value.end ? value.start + ' – ' + value.end : value.start : '';
  if (type === 'people') return Array.isArray(value) ? value.map(person => person.name).filter(Boolean).join(', ') : '';
  if (type === 'relation') return Array.isArray(value) ? value.map(item => item.id).filter(Boolean).join(', ') : '';
  if (type === 'formula') return propertyText({type:value?.type, [value?.type]: value?.[value?.type]});
  if (type === 'created_time' || type === 'last_edited_time') return value || '';
  return '';
}
function blockText(block) {
  const data = block?.[block?.type] || {};
  if (block?.type === 'child_page') return data.title || 'Untitled page';
  if (block?.type === 'child_database') return data.title || 'Untitled database';
  if (block?.type === 'equation') return data.expression || '';
  if (block?.type === 'divider') return '---';
  if (['image','video','file','pdf','audio'].includes(block?.type)) return data.caption ? richText(data.caption) : '[' + block.type + ']';
  if (block?.type === 'bookmark' || block?.type === 'embed' || block?.type === 'link_preview') return data.url || '';
  return richText(data.rich_text);
}
function paragraph(text) {
  return {object:'block', type:'paragraph', paragraph:{rich_text:[{type:'text', text:{content:String(text).slice(0,2000)}}]}};
}
function todo(item) {
  return {object:'block', type:'to_do', to_do:{rich_text:[{type:'text', text:{content:String(item.text).slice(0,2000)}}], checked:Boolean(item.done)}};
}

export async function notionPages(action, request, input, token, upstream, json) {
  const headers = {Authorization:'Bearer ' + token, 'Notion-Version':version, 'Content-Type':'application/json'};
  const read = async (url, options = {}) => {
    const response = await upstream(url, {headers, redirect:'error', signal:AbortSignal.timeout(20000), ...options});
    return response;
  };
  if (action === 'pages' && request.method === 'GET') {
    const cursor = input.searchParams.get('cursor') || '';
    if (cursor && (cursor.length > 200 || /[^\w\-.=]/.test(cursor))) return json(400, {error:'Invalid page cursor.'});
    const body = {page_size:50, sort:{direction:'descending', timestamp:'last_edited_time'}};
    if (cursor) body.start_cursor = cursor;
    const response = await read(api + '/search', {method:'POST', body:JSON.stringify(body)});
    if (!response.ok) return json(response.status === 401 ? 401 : 502, {error:'Could not list Notion pages. Check your account connection.'});
    const data = await response.json();
    const pages = (data.results || []).filter(item => item && !item.in_trash && !item.archived).map(item => ({
      id: item.id,
      title: item.object === 'data_source' || item.object === 'database' ? (richText(item.title) || item.name || 'Untitled') : pageTitle(item),
      kind: item.object === 'data_source' || item.object === 'database' ? 'database' : 'page',
      web: item.url
    })).filter(item => notionId(item.id));
    return json(200, {pages, more:Boolean(data.has_more), cursor:data.next_cursor || ''});
  }
  if (action === 'content' && request.method === 'GET') {
    const id = notionId(input.searchParams.get('id'));
    if (!id) return json(400, {error:'Choose a Notion page.'});
    const pageResponse = await read(api + '/pages/' + encodeURIComponent(id));
    if (!pageResponse.ok) return json(pageResponse.status === 401 ? 401 : 502, {error:'Could not read this Notion page.'});
    const page = await pageResponse.json();
    const lines = [], items = [];
    let remaining = 400;
    async function walk(blockId, depth) {
      let cursor = '';
      for (let hop = 0; hop < 20 && remaining > 0; hop++) {
        const url = new URL(api + '/blocks/' + encodeURIComponent(blockId) + '/children');
        url.searchParams.set('page_size', '50');
        if (cursor) url.searchParams.set('start_cursor', cursor);
        const response = await read(url);
        if (!response.ok) throw Object.assign(Error('Could not read this Notion page.'), {status: response.status === 401 ? 401 : 502});
        const data = await response.json();
        for (const block of data.results || []) {
          if (remaining-- <= 0) break;
          const text = blockText(block).trim();
          if (block.type === 'to_do') items.push({text: text || 'Untitled item', done: Boolean(block.to_do?.checked)});
          else if (text) lines.push((depth ? '  '.repeat(Math.min(depth, 4)) : '') + text);
          if (block.has_children && depth < 4 && !['child_page','child_database'].includes(block.type)) await walk(block.id, depth + 1);
        }
        if (!data.has_more || !data.next_cursor) break;
        cursor = data.next_cursor;
      }
    }
    try { await walk(id, 0); }
    catch (error) { return json(error.status || 502, {error: error.message || 'Could not read this Notion page.'}); }
    const content = lines.join('\n');
    if (content.length > 200000) return json(413, {error:'This page is too large to import.'});
    return json(200, {title: pageTitle(page), content, items, web: page.url});
  }
  if (action === 'table' && request.method === 'GET') {
    const id = notionId(input.searchParams.get('id'));
    if (!id) return json(400, {error:'Choose a Notion database.'});
    const rows = [];
    let cursor = '', columns = [];
    for (let hop = 0; hop < 20; hop++) {
      const body = {page_size:100};
      if (cursor) body.start_cursor = cursor;
      const response = await read(api + '/data_sources/' + encodeURIComponent(id) + '/query', {method:'POST', body:JSON.stringify(body)});
      if (!response.ok) return json(response.status === 401 ? 401 : 502, {error:'Could not read this Notion database.'});
      const data = await response.json();
      for (const page of data.results || []) {
        const properties = page.properties && typeof page.properties === 'object' ? page.properties : {};
        if (!columns.length) {
          columns = Object.keys(properties);
          const title = columns.find(name => properties[name]?.type === 'title');
          if (title) columns = [title, ...columns.filter(name => name !== title)];
        }
        rows.push(columns.map(name => propertyText(properties[name])));
        if (rows.length >= 1000) break;
      }
      if (rows.length >= 1000 || !data.has_more || !data.next_cursor) break;
      cursor = data.next_cursor;
    }
    return json(200, {rows: [columns, ...rows]});
  }
  if (action !== 'pages' || request.method !== 'POST') return json(405, {error:'Unknown Notion action.'});
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > 256000) return json(413, {error:'This note is too large.'}); chunks.push(chunk); }
  let note; try { note = JSON.parse(Buffer.concat(chunks).toString()); } catch { return json(400, {error:'Invalid note.'}); }
  const parent = notionId(note?.parent);
  if (typeof note?.name !== 'string' || !note.name.trim() || typeof note.content !== 'string' || !Array.isArray(note.items) ||
      note.items.some(item => typeof item?.text !== 'string') || !parent) return json(400, {error:'Choose a valid note and parent page.'});
  const children = [
    ...note.content.split('\n').filter(line => line.length).slice(0, 80).map(paragraph),
    ...note.items.slice(0, 20).map(todo)
  ].slice(0, 100);
  const response = await read(api + '/pages', {method:'POST', body:JSON.stringify({
    parent: {page_id: parent},
    properties: {title: {title: [{type:'text', text:{content: note.name.trim().slice(0, 2000)}}]}},
    children
  })});
  if (!response.ok) return json(502, {error:'Notion could not create this page. Check whether it appears in the parent page before retrying.'});
  const page = await response.json();
  return json(201, {web: page.url});
}
