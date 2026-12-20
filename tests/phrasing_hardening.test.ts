import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractCaseHybrid } from '../src/extract/index.ts';
import { evaluateContextWar, evaluateContextWarAsync } from '../src/pipeline/index.ts';
import { parseCaseInput } from '../src/pipeline/validate.ts';
import type { InputDocument } from '../src/types/contextWar.ts';

interface ContextWarInput {
  question: string;
  documents: InputDocument[];
}

interface HardeningCase {
  id: string;
  group: string;
  input: ContextWarInput;
  expectedDecision: 'eligible' | 'ineligible' | 'insufficient_info';
  mustCite?: string[];
  mustNotCite?: string[];
}

const CASES: HardeningCase[] = [
  // Group A: CGPA / GPA / aggregate / percentage & scales (1-10)
  {
    id: 'P01_cgpa_pipe_10pt_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Ananya eligible for Orion?',
      documents: [
        { id: 'D1', text: 'Final Circular — Orion: CGPA >= 7.0 (10-point scale). Backlogs: 0.' },
        { id: 'D2', text: 'Registrar | Ananya | CGPA | 7.4/10 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P02_cumulative_gpa_prose_ineligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Vikram eligible for Nova?',
      documents: [
        { id: 'D1', text: 'Final Policy — Nova: Minimum cumulative GPA of 7.5 out of 10. Zero arrears.' },
        { id: 'D2', text: 'Transcript: Vikram holds a cumulative GPA of 7.1 out of 10 and has 0 arrears.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P03_aggregate_percentage_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Sneha eligible for Cobalt?',
      documents: [
        { id: 'D1', text: 'Final Notice — Cobalt: Aggregate score at least 70%. No active backlogs.' },
        { id: 'D2', text: 'Grade Sheet: Sneha achieved an aggregate of 73.5% with 0 backlogs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P04_four_point_scale_matching_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Kunal eligible for Vega?',
      documents: [
        { id: 'D1', text: 'Final Policy — Vega: GPA >= 3.2 (4.0 scale). Zero backlogs.' },
        { id: 'D2', text: 'Transcript: Kunal has GPA 3.5 on a 4.0 scale and zero backlogs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P05_four_point_to_ten_point_with_table_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Diya eligible for Atlas?',
      documents: [
        { id: 'D1', text: 'Final Notice — Atlas: CGPA >= 7.5 (10-point scale). Backlogs: 0.' },
        { id: 'D2', text: 'Conversion Table (official): 4.0 scale to 10-point scale: multiply by 2.5.' },
        { id: 'D3', text: 'Transcript: Diya has GPA 3.2/4.0 and 0 active backlogs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
  },
  {
    id: 'P06_percentage_policy_vs_10pt_converts_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Nikhil eligible for Beacon?',
      documents: [
        { id: 'D1', text: 'Final Policy — Beacon: Minimum 75% aggregate. Backlogs: 0.' },
        { id: 'D2', text: 'Registrar: Nikhil | CGPA | 8.2/10 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P07_10pt_policy_vs_4pt_converts_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Priya eligible for Comet?',
      documents: [
        { id: 'D1', text: 'Final Policy — Comet: CGPA >= 7.0/10. Zero arrears.' },
        { id: 'D2', text: 'Transcript: Priya | GPA | 3.4/4.0 | Arrears | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P08_overall_percentage_prose_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Tanvi eligible for Horizon?',
      documents: [
        { id: 'D1', text: 'Final Circular — Horizon: Minimum overall percentage 65%. No backlogs allowed.' },
        { id: 'D2', text: 'Exam Cell: Tanvi overall percentage is 71.2%. Active backlogs: 0.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P09_out_of_10_gpa_eligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Aarav eligible for Nimbus?',
      documents: [
        { id: 'D1', text: 'Final Policy — Nimbus: At least 7.2 GPA (10-point scale). Backlogs: 0.' },
        { id: 'D2', text: 'Academic Record: Aarav has a GPA of 7.9 out of 10. Arrears: 0.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P10_scored_percentage_below_cutoff_ineligible',
    group: 'score_and_scale',
    input: {
      question: 'Is Rahul eligible for Spire?',
      documents: [
        { id: 'D1', text: 'Final Notice — Spire: Minimum aggregate percentage 70%. Backlogs: 0.' },
        { id: 'D2', text: 'Transcript: Rahul scored 68% aggregate. Backlogs: 0.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
  },

  // Group B: backlogs, arrears, supplementary exams pending, KT, cleared (11-20)
  {
    id: 'P11_zero_active_backlogs_eligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Kavya eligible for Pulse?',
      documents: [
        { id: 'D1', text: 'Final Policy — Pulse: CGPA >= 6.5. No backlogs permitted.' },
        { id: 'D2', text: 'Registrar: Kavya has CGPA 7.2 and zero active backlogs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P12_one_active_arrear_ineligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Rohan eligible for Matrix?',
      documents: [
        { id: 'D1', text: 'Final Policy — Matrix: CGPA >= 6.0; arrears not allowed.' },
        { id: 'D2', text: 'Registrar: Rohan has CGPA 8.0 and 1 active arrear.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P13_two_supplementary_exams_pending_ineligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Aditya eligible for Quasar?',
      documents: [
        { id: 'D1', text: 'Final Circular — Quasar: CGPA >= 6.5. Zero supplementary exams pending.' },
        { id: 'D2', text: 'Transcript: Aditya | CGPA | 7.8' },
        { id: 'D3', text: 'Exam Cell: Aditya has 2 supplementary exams pending.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
  },
  {
    id: 'P14_zero_supplementary_pending_eligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Pooja eligible for Stratos?',
      documents: [
        { id: 'D1', text: 'Final Circular — Stratos: CGPA >= 7.0. Backlogs are not allowed.' },
        { id: 'D2', text: 'Transcript: Pooja | CGPA | 7.4' },
        { id: 'D3', text: 'Exam Cell: Pooja has 0 supplementary exams pending.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2', 'D3'],
  },
  {
    id: 'P15_one_live_kt_ineligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Siddharth eligible for Zenith?',
      documents: [
        { id: 'D1', text: 'Final Policy — Zenith: CGPA >= 6.5. Zero active backlogs allowed.' },
        { id: 'D2', text: 'Transcript: Siddharth | CGPA | 7.9' },
        { id: 'D3', text: 'Exam Cell: Siddharth has 1 live KT in Operating Systems.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
  },
  {
    id: 'P16_zero_live_kts_eligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Nisha eligible for Aurora?',
      documents: [
        { id: 'D1', text: 'Final Notice — Aurora: CGPA >= 7.0. Backlogs: 0.' },
        { id: 'D2', text: 'Transcript: Nisha | CGPA | 7.6' },
        { id: 'D3', text: 'Exam Cell: Nisha has no active KTs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2', 'D3'],
  },
  {
    id: 'P17_past_kts_all_cleared_eligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Harsh eligible for Delta?',
      documents: [
        { id: 'D1', text: 'Final Policy — Delta: CGPA >= 7.0. No active backlogs.' },
        { id: 'D2', text: 'Registrar: Harsh has CGPA 7.5. He had 2 KTs earlier, all cleared.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
  },
  {
    id: 'P18_past_backlog_cleared_in_supplementary_eligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Mira eligible for Echo?',
      documents: [
        { id: 'D1', text: 'Final Circular — Echo: CGPA >= 6.8. Zero backlogs.' },
        { id: 'D2', text: 'Transcript: Mira | CGPA | 7.2' },
        { id: 'D3', text: 'Exam Cell: Mira had 1 backlog in DBMS, cleared in supplementary exam; active arrears: 0.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2', 'D3'],
  },
  {
    id: 'P19_reexam_still_pending_ineligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Varun eligible for Flux?',
      documents: [
        { id: 'D1', text: 'Final Policy — Flux: CGPA >= 6.5. No active backlogs allowed.' },
        { id: 'D2', text: 'Transcript: Varun | CGPA | 7.6' },
        { id: 'D3', text: 'Exam Cell: Varun has 1 re-exam still pending in Networks.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
  },
  {
    id: 'P20_cleared_one_but_one_supplementary_pending_ineligible',
    group: 'backlogs_kt',
    input: {
      question: 'Is Isha eligible for Helix?',
      documents: [
        { id: 'D1', text: 'Final Notice — Helix: CGPA >= 7.0; backlogs not allowed.' },
        { id: 'D2', text: 'Transcript: Isha | CGPA | 8.1' },
        { id: 'D3', text: 'Exam Cell: Isha cleared 1 arrear, but has 1 supplementary exam pending.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
  },

  // Group C: Policy words: Final, Circular, Draft, Proposed, Rumour, Slack message, someone heard (21-30)
  {
    id: 'P21_official_circular_beats_draft_circular',
    group: 'policy_words',
    input: {
      question: 'Is Rhea eligible for Kestrel?',
      documents: [
        { id: 'D1', text: 'Official Circular — Kestrel: CGPA >= 7.5. Zero arrears.' },
        { id: 'D2', text: 'Draft Circular — Kestrel: CGPA >= 6.0. Zero arrears.' },
        { id: 'D3', text: 'Registrar | Rhea | CGPA | 7.2 | Arrears | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P22_final_notice_beats_proposed_criteria',
    group: 'policy_words',
    input: {
      question: 'Is Omar eligible for Linden?',
      documents: [
        { id: 'D1', text: 'Final Notice — Linden: Minimum CGPA 7.4. Backlogs: 0.' },
        { id: 'D2', text: 'Proposed criteria — Linden: Minimum CGPA 6.0. Backlogs: 0.' },
        { id: 'D3', text: 'Registrar | Omar | CGPA | 7.0 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P23_proposed_policy_alone_insufficient',
    group: 'policy_words',
    input: {
      question: 'Is Sana eligible for Merlin?',
      documents: [
        { id: 'D1', text: 'Proposed policy — Merlin: CGPA >= 6.5. Zero backlogs.' },
        { id: 'D2', text: 'Registrar | Sana | CGPA | 8.2 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'insufficient_info',
  },
  {
    id: 'P24_tentative_guidelines_alone_insufficient',
    group: 'policy_words',
    input: {
      question: 'Is Neil eligible for Opal?',
      documents: [
        { id: 'D1', text: 'Tentative guidelines — Opal: CGPA >= 6.5. Zero arrears.' },
        { id: 'D2', text: 'Registrar | Neil | CGPA | 8.0 | Arrears | 0' },
      ],
    },
    expectedDecision: 'insufficient_info',
  },
  {
    id: 'P25_final_circular_beats_proposed_amendment',
    group: 'policy_words',
    input: {
      question: 'Is Maya eligible for Quartz?',
      documents: [
        { id: 'D1', text: 'Final Circular — Quartz: CGPA >= 7.0. No backlogs.' },
        { id: 'D2', text: 'Proposed policy update (under review) — Quartz: CGPA >= 8.5. No backlogs.' },
        { id: 'D3', text: 'Registrar | Maya | CGPA | 7.3 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P26_rumour_lower_cutoff_ignored',
    group: 'policy_words',
    input: {
      question: 'Is Yash eligible for Ridge?',
      documents: [
        { id: 'D1', text: 'Final Circular — Ridge: Minimum CGPA 7.5. Zero backlogs.' },
        { id: 'D2', text: 'Rumour: Ridge lowered cutoff to 6.0 CGPA this year.' },
        { id: 'D3', text: 'Registrar | Yash | CGPA | 7.0 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P27_slack_message_higher_cutoff_ignored',
    group: 'policy_words',
    input: {
      question: 'Is Aria eligible for Summit?',
      documents: [
        { id: 'D1', text: 'Final Circular — Summit: CGPA >= 7.0. Zero arrears.' },
        { id: 'D2', text: 'Slack message: Summit cutoff is now 8.5 CGPA.' },
        { id: 'D3', text: 'Registrar | Aria | CGPA | 7.4 | Arrears | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P28_slack_dm_policy_alone_insufficient',
    group: 'policy_words',
    input: {
      question: 'Is Leo eligible for Timber?',
      documents: [
        { id: 'D1', text: 'Slack message: Timber requires CGPA >= 6.5 and zero backlogs.' },
        { id: 'D2', text: 'Registrar | Leo | CGPA | 7.8 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'insufficient_info',
  },
  {
    id: 'P29_someone_heard_ignored',
    group: 'policy_words',
    input: {
      question: 'Is Zara eligible for Umber?',
      documents: [
        { id: 'D1', text: 'Final Notice — Umber: CGPA >= 7.0. Backlogs: 0.' },
        { id: 'D2', text: 'Someone heard Umber raised cutoff to 8.8 CGPA.' },
        { id: 'D3', text: 'Registrar | Zara | CGPA | 7.3 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P30_later_draft_memo_loses_official_circular',
    group: 'policy_words',
    input: {
      question: 'Is Kabir eligible for Valor?',
      documents: [
        { id: 'D1', text: 'Date: 2026-02-01\nOfficial Circular — Valor: Minimum CGPA 7.5. Zero backlogs.' },
        { id: 'D2', text: 'Date: 2026-04-10\nDraft Memo — Valor: Minimum CGPA 6.5. Zero backlogs.' },
        { id: 'D3', text: 'Registrar | Kabir | CGPA | 7.1 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },

  // Group D: Unofficial / unreliable sources (31-40)
  {
    id: 'P31_whatsapp_forward_gpa_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Vivaan eligible for Willow?',
      documents: [
        { id: 'D1', text: 'Final Policy — Willow: CGPA >= 7.5. Backlogs: 0.' },
        { id: 'D2', text: 'Registrar | Vivaan | CGPA | 6.9 | Backlogs | 0' },
        { id: 'D3', text: 'WhatsApp forward: Vivaan actually has CGPA 8.0 now.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
    mustNotCite: ['D3'],
  },
  {
    id: 'P32_whatsapp_voice_note_policy_alone_insufficient',
    group: 'unofficial_sources',
    input: {
      question: 'Is Sanya eligible for Xenon?',
      documents: [
        { id: 'D1', text: 'WhatsApp voice note: Xenon only needs CGPA 6.0 and 0 arrears.' },
        { id: 'D2', text: 'Registrar | Sanya | CGPA | 7.5 | Arrears | 0' },
      ],
    },
    expectedDecision: 'insufficient_info',
  },
  {
    id: 'P33_friend_says_cleared_backlog_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Aryan eligible for Yarrow?',
      documents: [
        { id: 'D1', text: 'Final Notice — Yarrow: CGPA >= 6.5. Zero backlogs.' },
        { id: 'D2', text: 'Registrar | Aryan | CGPA | 7.8 | Backlogs | 1' },
        { id: 'D3', text: 'Friend says: Aryan cleared all his backlogs yesterday.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
    mustNotCite: ['D3'],
  },
  {
    id: 'P34_my_friend_told_me_cutoff_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Ishaan eligible for Zephyr?',
      documents: [
        { id: 'D1', text: 'Final Policy — Zephyr: CGPA >= 7.5. Zero backlogs.' },
        { id: 'D2', text: 'My friend told me Zephyr dropped the cutoff to 6.5.' },
        { id: 'D3', text: 'Registrar | Ishaan | CGPA | 7.1 | Backlogs | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P35_hearsay_cutoff_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Tara eligible for Acme?',
      documents: [
        { id: 'D1', text: 'Final Policy — Acme: CGPA >= 7.2. Zero arrears.' },
        { id: 'D2', text: 'Hearsay: Acme minimum CGPA is 8.5.' },
        { id: 'D3', text: 'Registrar | Tara | CGPA | 7.5 | Arrears | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P36_telegram_policy_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Reyansh eligible for Birch?',
      documents: [
        { id: 'D1', text: 'Final Circular — Birch: CGPA >= 7.0. Zero arrears.' },
        { id: 'D2', text: 'Telegram channel: Birch raised minimum CGPA to 8.2.' },
        { id: 'D3', text: 'Registrar | Reyansh | CGPA | 7.4 | Arrears | 0' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P37_classmate_mentioned_gpa_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Meera eligible for Clover?',
      documents: [
        { id: 'D1', text: 'Final Policy — Clover: CGPA >= 7.0. Zero backlogs.' },
        { id: 'D2', text: 'Registrar | Meera | CGPA | 6.7 | Backlogs | 0' },
        { id: 'D3', text: 'Classmate mentioned Meera has a CGPA of 7.8.' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D2'],
    mustNotCite: ['D3'],
  },
  {
    id: 'P38_blog_post_rumour_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Kabir eligible for Dune?',
      documents: [
        { id: 'D1', text: 'Final Notice — Dune: CGPA >= 7.0. Backlogs are not allowed.' },
        { id: 'D2', text: 'Blog post: Dune reportedly allows up to 2 backlogs this season.' },
        { id: 'D3', text: 'Registrar | Kabir | CGPA | 7.6 | Backlogs | 1' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P39_ta_texted_cutoff_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Anvi eligible for Elm?',
      documents: [
        { id: 'D1', text: 'Final Policy — Elm: CGPA >= 7.5. Zero arrears.' },
        { id: 'D2', text: 'TA texted: Elm cutoff might be 6.0.' },
        { id: 'D3', text: 'Registrar | Anvi | CGPA | 7.1 | Arrears | 0' },
      ],
    },
    expectedDecision: 'ineligible',
    mustCite: ['D1', 'D3'],
    mustNotCite: ['D2'],
  },
  {
    id: 'P40_forwarded_message_fake_backlog_ignored',
    group: 'unofficial_sources',
    input: {
      question: 'Is Aarohi eligible for Fern?',
      documents: [
        { id: 'D1', text: 'Final Policy — Fern: CGPA >= 7.0. Zero backlogs.' },
        { id: 'D2', text: 'Registrar | Aarohi | CGPA | 7.8 | Backlogs | 0' },
        { id: 'D3', text: 'Forwarded message: Aarohi has 2 active backlogs.' },
      ],
    },
    expectedDecision: 'eligible',
    mustCite: ['D1', 'D2'],
    mustNotCite: ['D3'],
  },
];

describe('Phrasing hardening — 40 varied unseen packets', () => {
  for (const tc of CASES) {
    it(`${tc.id} (${tc.group})`, () => {
      const res = evaluateContextWar(tc.input);
      assert.equal(
        res.decision,
        tc.expectedDecision,
        `${tc.id}: expected ${tc.expectedDecision}, got ${res.decision} (evidence=${JSON.stringify(res.evidence)})`,
      );
      if (tc.mustCite) {
        for (const id of tc.mustCite) {
          assert.ok(
            res.evidence.includes(id),
            `${tc.id}: expected ${id} in evidence ${JSON.stringify(res.evidence)}`,
          );
        }
      }
      if (tc.mustNotCite) {
        for (const id of tc.mustNotCite) {
          assert.ok(
            !res.evidence.includes(id),
            `${tc.id}: expected ${id} NOT in evidence ${JSON.stringify(res.evidence)}`,
          );
        }
      }
    });
  }
});

describe('extractCaseHybrid fail-safe guarantees (<= 5s fallback)', () => {
  const sampleInput: ContextWarInput = {
    question: 'Is Aarohi eligible for Fern?',
    documents: [
      { id: 'D1', text: 'Final Policy — Fern: CGPA >= 7.0. Zero backlogs.' },
      { id: 'D2', text: 'Registrar | Aarohi | CGPA | 7.8 | Backlogs | 0' },
    ],
  };

  it('falls back immediately to regex when GEMINI_API_KEY is missing', async () => {
    const start = Date.now();
    const out = await extractCaseHybrid(parseCaseInput(sampleInput), {
      apiKey: '',
      disableCache: true,
    });
    const elapsed = Date.now() - start;
    assert.equal(out.extractionSource, 'regex');
    assert.ok(elapsed < 5000, `expected < 5000ms, got ${elapsed}ms`);

    const res = await evaluateContextWarAsync(sampleInput, {
      apiKey: '',
      disableCache: true,
    });
    assert.deepEqual(Object.keys(res).sort(), ['decision', 'evidence']);
    assert.equal(res.decision, 'eligible');
    assert.deepEqual(res.evidence, ['D1', 'D2']);
  });

  it('falls back safely to regex when LLM throws an error', async () => {
    const start = Date.now();
    const res = await evaluateContextWarAsync(sampleInput, {
      apiKey: 'fake-key',
      disableCache: true,
      retryDelayMs: 50,
      callLlm: async () => {
        throw new Error('503 Service Unavailable');
      },
    });
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 5000, `expected < 5000ms, got ${elapsed}ms`);
    assert.deepEqual(Object.keys(res).sort(), ['decision', 'evidence']);
    assert.equal(res.decision, 'eligible');
    assert.deepEqual(res.evidence, ['D1', 'D2']);
  });

  it('falls back within 5 seconds when LLM hangs indefinitely (default timeout)', async () => {
    const start = Date.now();
    const res = await evaluateContextWarAsync(sampleInput, {
      apiKey: 'fake-key',
      disableCache: true,
      callLlm: (_payload, signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 5000, `expected fallback < 5000ms with default timeout, got ${elapsed}ms`);
    assert.deepEqual(Object.keys(res).sort(), ['decision', 'evidence']);
    assert.equal(res.decision, 'eligible');
    assert.deepEqual(res.evidence, ['D1', 'D2']);
  });
});
