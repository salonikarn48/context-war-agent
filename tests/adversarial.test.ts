import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateContextWar } from '../src/pipeline/index.ts';
type C = {name:string; q:string; docs:string[]; exp:string; ev?:string[]};
const mk=(c:C)=>({case_id:c.name,question:c.q,documents:c.docs.map((t,i)=>({id:'D'+(i+1),text:t}))});
const cases:C[]=[
{name:'demo-formal',q:'Does Asha Rao qualify for the Nexa drive?',docs:[
 'Placement Policy (FINAL), Nexa Systems: eligible students must hold a CGPA of at least 7.0 and have zero active backlogs.',
 'DRAFT policy, Nexa Systems: minimum CGPA is 7.5. Not yet approved.',
 'Registrar record: Asha Rao, cumulative GPA 7.2 on a 10-point scale.',
 'Hostel notice: mess timings change from Monday.',
 'Exam cell: Asha Rao has no active backlogs as of this semester.'],exp:'eligible',ev:['D1','D3','D5']},
{name:'correction-lowers',q:'Is Asha Rao eligible for Nexa?',docs:[
 'Nexa policy (final): minimum CGPA 7.0; maximum active backlogs 0.',
 'Asha Rao: CGPA 7.2.',
 'Asha Rao: active backlogs 0.',
 'Registrar correction to D2: Asha Rao\'s CGPA was entered incorrectly. The corrected CGPA is 6.8.'],exp:'ineligible'},
{name:'correction-chain',q:'Is Ravi eligible for Nexa?',docs:[
 'Nexa policy (final): CGPA >= 7.0 and no active backlogs.',
 'Ravi Menon CGPA is 6.5.',
 'Ravi Menon has no active backlogs.',
 'Official correction of D2: Ravi Menon CGPA is 7.1.',
 'Official correction of D4: Ravi Menon CGPA is 6.9.'],exp:'ineligible'},
{name:'rumor',q:'Is Meera eligible for Nexa?',docs:[
 'Nexa policy final: min CGPA 7.0, active backlogs must be 0.',
 'Meera Iyer CGPA 7.4',
 'Meera Iyer active backlogs: 0',
 'WhatsApp forward: heard Meera failed Maths and has a backlog now!!'],exp:'eligible',ev:['D1','D2','D3']},
{name:'other-company',q:'Is Kabir eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Orbit Labs policy final: CGPA at least 8.5, zero active backlogs.',
 'Kabir Shah CGPA 7.3',
 'Kabir Shah active backlogs 0'],exp:'eligible',ev:['D1','D3','D4']},
{name:'other-student',q:'Is Zoya Khan eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Zoya Khan CGPA 6.4',
 'Zoya Khan active backlogs 0',
 'Zoya Ali CGPA 8.9'],exp:'ineligible',ev:['D1','D2']},
{name:'conflict',q:'Is Dev eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Dev Patel CGPA 7.2 per the registrar.',
 'Dev Patel CGPA 6.8 per the department office.',
 'Dev Patel has no active backlogs.'],exp:'insufficient_info'},
{name:'disq+missing',q:'Is Tara eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Tara Nair has 2 active backlogs.'],exp:'ineligible',ev:['D1','D2']},
{name:'missing',q:'Is Tara eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Tara Nair CGPA 7.9.'],exp:'insufficient_info'},
{name:'cleared-vs-active',q:'Is Isha eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Isha Gupta CGPA 7.1',
 'Isha Gupta failed Data Structures in semester 2 and cleared it in semester 4. No active backlogs remain.'],exp:'eligible'},
{name:'boundary-699',q:'Is Omar eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs.',
 'Omar Sheikh CGPA 6.99',
 'Omar Sheikh active backlogs 0'],exp:'ineligible',ev:['D1','D2']},
{name:'policy-update-final-later',q:'Is Neha eligible for Nexa?',docs:[
 'Nexa policy (final, dated 2 Feb): CGPA at least 7.0.  Zero active backlogs.',
 'Nexa policy (final, revised 20 Feb): CGPA at least 7.5. Supersedes the 2 Feb policy.',
 'Neha Das CGPA 7.2',
 'Neha Das active backlogs 0'],exp:'ineligible'},
{name:'draft-later-says-draft',q:'Is Neha eligible for Nexa?',docs:[
 'Nexa policy (final, dated 2 Feb): CGPA at least 7.0 and zero active backlogs.',
 'Draft proposal dated 20 Feb: Nexa may raise the CGPA cutoff to 7.5.',
 'Neha Das CGPA 7.2',
 'Neha Das active backlogs 0'],exp:'eligible',ev:['D1','D3','D4']},
{name:'question-different-wording',q:'Can Asha Rao sit for the Nexa placement drive?',docs:[
 'Nexa drive rules: candidates need CGPA 7 or higher and must have cleared all backlogs.',
 'Asha Rao – CGPA: 7.2',
 'Asha Rao – backlogs: none'],exp:'eligible'},
{name:'policy-with-extra-criterion',q:'Is Rohan eligible for Nexa?',docs:[
 'Nexa policy final: CGPA at least 7.0, zero active backlogs, and attendance of at least 75%.',
 'Rohan Jain CGPA 7.5',
 'Rohan Jain active backlogs 0',
 'Rohan Jain attendance 68%'],exp:'ineligible',ev:['D1','D4']},
{name:'branch',q:'Is Sana eligible for Nexa?',docs:[
 'Nexa policy final: open to CSE and IT branches only. CGPA at least 7.0.',
 'Sana Verma is enrolled in the Mechanical branch.',
 'Sana Verma CGPA 8.2'],exp:'ineligible'},
];

for (const c of cases) {
  test(`adversarial: ${c.name}`, () => {
    const r = evaluateContextWar(mk(c));
    assert.equal(r.decision, c.exp);
    if (c.ev) assert.deepEqual(r.evidence, c.ev);
    assert.deepEqual(Object.keys(r).sort(), ['decision', 'evidence']);
  });
}
