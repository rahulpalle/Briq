// Encode the entire room UUID so no new lookup table or signaling protocol is needed.
const meetingLinks = (() => {
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  function encode(room) {
    if (!uuid.test(room)) return '';
    const bytes=room.replaceAll('-','').match(/../g).map(pair=>parseInt(pair,16));
    return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').slice(0,22);
  }
  function decode(code) {
    if (!/^[A-Za-z0-9_-]{22}$/.test(code)) return '';
    const raw=atob(code.replaceAll('-','+').replaceAll('_','/')+'==');
    const hex=Array.from(raw,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
    const room=hex.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
    return encode(room)===code ? room : '';
  }
  function fromPath(url) {
    const local=url.origin===location.origin ||
      (['https://briq.sh','https://www.briq.sh'].includes(location.origin) && ['https://briq.sh','https://www.briq.sh'].includes(url.origin));
    const service=url.origin===window.briqMeetingOrigin || url.origin==='https://meet.briq.sh';
    if (url.username || url.password || (!local && !service)) return '';
    const match=url.pathname.match(/^\/(?:(join|meetings)\/)?([\w-]{22})$/);
    if (!match || (!match[1] && !service && !document.querySelector('#lobby'))) return '';
    return decode(match[2]);
  }
  function invite(room) {
    const host=window.briqInviteOrigin || document.querySelector('meta[name="briq-invite-origin"]')?.content;
    const standalone=location.hostname==='meet.briq.sh';
    return new URL((host || standalone ? '/' : '/join/')+encode(room),host || location.origin).href;
  }
  return {encode,decode,fromPath,invite};
})();
