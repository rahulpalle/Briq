import {createLocalMeeting,localScoutOptions} from './meeting-scout-local.mjs';
const server=createLocalMeeting(localScoutOptions());
server.on('error',e=>{console.error(e.message);process.exitCode=1;});
server.listen(18477,'127.0.0.1',()=>console.log('http://127.0.0.1:18477/meetings'));
