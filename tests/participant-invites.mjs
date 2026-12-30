import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const client=readFileSync(new URL('../src/features/meetings/participant.js',import.meta.url),'utf8');
const invite=runInNewContext(client.split('window.roomScout=')[0]+'\nmeetingJoinIntent');
const yes=[
 'join','join the meeting','enter the call','can you hop on?','come in','please join us',
 'be part of this meeting','start listening','jump in','join chat','Rejoin us!','join in on our call',
 'would you mind joining us?', 'can u join pls','join us in this meeting','could you hop into our call',
 'invite to the meeting','add to this call','connect to the meeting','attend the meeting','dial in',
 'drop into the chat','hey, please join the meeting now','hop on with us','come back','join in',
 'please come join us','listen in','could we bring you in','join and take notes','join the room',
 'participate in the discussion','join our video call','come into the meeting','please join us on the call',
 'is it possible for you to join','please re-join','enter call','join the meeting chat','can you join here?',
 'please jump on this call','join our group call','go ahead and join','come aboard','we need you to join us',
 'invite','add','join us for the meeting','connect','can you please join the call right now?'
];
const no=[
 'do not join','don’t join this call','never join','join later','join tomorrow','join at 4 pm',
 'join next week','join if I ask again','when did you join','who joined','how can I join','join two files',
 'join the tables','join the mailing list','enter the data','enter my password','connect to my calendar',
 'invite Maya','add a task','invite everyone','join this other meeting','can you join my project',
 'say “join”','"join"','what did we decide?','draft an email','leave','mute','join us after lunch',
 'join us in 5 minutes','listen to music','join the meeting notes','join this meeting? actually do not',
 'do you know how to join','add me to the call','can you tell me who joined','call in a favor','join.example.com'
];
for(const q of yes)assert.equal(invite(q),true,q);
for(const q of no)assert.equal(invite(q),false,q);
console.log('PASS',yes.length,'invitations and',no.length,'non-invites');
