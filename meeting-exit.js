'use strict';

const meetingExit = (() => {
  const key='briq.activeMeeting';
  function remember(meeting){
    try{sessionStorage.setItem(key,JSON.stringify(meeting));}catch{}
  }
  function saved(){
    try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}
  }
  function forget(room){
    try{if(!room || saved()?.room===room)sessionStorage.removeItem(key);}catch{}
  }
  function takeReload(room){
    if(performance.getEntriesByType('navigation')[0]?.type!=='reload')return null;
    const meeting=saved();
    if(!meeting || room && meeting.room!==room)return null;
    forget(meeting.room);
    if(meeting.unloadedAt && Date.now()-meeting.unloadedAt>60000)return null;
    return meetingLinks.encode(meeting.room) ? meeting : null;
  }
  async function status(meeting){
    try{
      const response=await fetch('/api/meetings/'+meeting.room+'/role',{cache:'no-store',signal:AbortSignal.timeout(5000)});
      if(!response.ok)return 'unavailable';
      const {participants,startedAt,completed}=await response.json();
      if(completed?.startedAt===meeting.startedAt || participants===0 ||
        participants>0 && startedAt && startedAt!==meeting.startedAt && meeting.serverStart)return 'ended';
      if(Number.isSafeInteger(participants) && participants>0)return 'left';
    }catch{}
    return 'unavailable';
  }
  async function afterReload(meeting){
    const reason=await status(meeting);
    if(reason==='ended')return reason;
    // The previous document sends its leave request during the reload.
    await new Promise(resolve=>setTimeout(resolve,500));
    return status(meeting);
  }
  function clear(){
    document.querySelector('.meeting-exit-notice')?.remove();
  }
  function show(meeting,reason,reopen){
    clear();
    const card=document.createElement('section');
    card.className='meeting-exit-notice';
    card.setAttribute('aria-label','Meeting exit');
    const header=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=meeting.title || 'Untitled meeting';
    const close=document.createElement('button');
    close.type='button';
    close.textContent='×';
    close.setAttribute('aria-label','Dismiss meeting notice');
    close.onclick=()=>card.remove();
    header.append(name,close);
    const message=document.createElement('p');
    message.setAttribute('role','status');
    message.textContent=reason==='ended'?'This meeting has ended.':
      reason==='left'?'You have left this meeting':'Couldn’t check whether the meeting is still running.';
    card.append(header,message);
    if(reason==='left'){
      const rejoin=document.createElement('button');
      rejoin.className='meeting-exit-rejoin';
      rejoin.type='button';
      rejoin.textContent='Rejoin meeting';
      rejoin.onclick=async()=>{
        rejoin.disabled=true;
        const current=await status(meeting);
        if(!card.isConnected)return;
        if(current==='left'){
          card.remove();
          reopen();
        }else show(meeting,current,reopen);
      };
      card.append(rejoin);
    }
    document.body.append(card);
  }
  return {remember,forget,takeReload,status,afterReload,clear,show};
})();
