// Severity scale, rig-state labels and the decision-support knowledge base.
// Advisory content based on general drilling practice – always defer to the
// well program, the driller and the company representative.

export const SEV = [
  { name: 'NORMAL',   color: '#34d399', hex: 0x34d399, text: 'Operations within expected envelope' },
  { name: 'WATCH',    color: '#facc15', hex: 0xfacc15, text: 'Early deviation – keep monitoring' },
  { name: 'WARNING',  color: '#fb923c', hex: 0xfb923c, text: 'Developing problem – investigate and prepare mitigation' },
  { name: 'CRITICAL', color: '#f43f5e', hex: 0xf43f5e, text: 'Strong indication – verify immediately and act per procedure' }
];

// Inferred from the behaviour of each Pason "Rig Super State" code in this dataset.
export const RIG_STATE = {
  0: 'Static / connection',
  1: 'Drilling',
  4: 'Circulating / reaming',
  5: 'Idle in slips',
  7: 'Tripping'
};

export const ACTIVE_STATES = new Set([1, 4, 7]);

export const RULES = {
  SPP_SPIKE: {
    title: 'Standpipe pressure spike',
    group: 'Hydraulics',
    means: 'Pump pressure rose well above its recent baseline while pump output stayed steady. Something in the circulation path is restricting flow.',
    causes: [
      'Plugged bit nozzle, motor or MWD tool',
      'Annular pack-off / cuttings loading (poor hole cleaning)',
      'Unstable or sloughing formation around the BHA',
      'Mud property change (solids, viscosity)'
    ],
    actions: [
      'Confirm pump strokes / flow are really unchanged (rule out a pump-rate change)',
      'Pick up off bottom and see whether pressure normalises',
      'Do not exceed maximum allowable SPP; avoid abrupt pump shut-down if a pack-off is suspected',
      'Check shakers for cuttings load; review mud rheology; consider a hole-cleaning sweep',
      'Reduce ROP until hole cleaning is back in control; inform the company representative'
    ]
  },
  SPP_DROP: {
    title: 'Standpipe pressure drop',
    group: 'Hydraulics',
    means: 'Pump pressure fell below its recent baseline at steady pump output – a loss of circulating resistance.',
    causes: [
      'Drill-string washout (pipe body or tool joint)',
      'Pump liner / valve failure or surface-line leak',
      'Lost bit nozzle or jet erosion',
      'Lighter / gas-cut mud or lost returns'
    ],
    actions: [
      'Compare pump strokes with flow and standpipe pressure; inspect pumps and surface lines',
      'Cross-check pit volume for a simultaneous loss',
      'If pressure keeps falling with no surface cause, plan a string inspection – an active washout can lead to a twist-off',
      'Record depth and pressure trend for the post-job review'
    ]
  },
  OVERPULL: {
    title: 'Hook-load overpull',
    group: 'Hole condition',
    means: 'Hook load is well above the local trend while the string is moving – the pipe is dragging against the hole.',
    causes: [
      'Tight hole, ledges or key-seating',
      'Cuttings bed / pack-off behind the BHA',
      'Differential sticking tendency',
      'Swelling or collapsing formation; dogleg section'
    ],
    actions: [
      'Stop and stay within the planned overpull margin – no repeated hard pulls',
      'Work the pipe with rotation and circulation (back-ream) per the well program',
      'Check torque and standpipe pressure for the same interval',
      'Mark the depth and review the hole-cleaning plan before the next trip'
    ]
  },
  TORQUE_SPIKE: {
    title: 'Rotary torque spike',
    group: 'Hole condition',
    means: 'Torque jumped to a multiple of its recent value while rotating – the string or bit is hanging up.',
    causes: [
      'Stick-slip or bit / BHA hang-up',
      'Tight hole or poor hole cleaning',
      'Hard stringer or sudden formation change',
      'Damaged bit or stabiliser'
    ],
    actions: [
      'Reduce WOB, adjust RPM to break stick-slip',
      'Pick up and check free-rotating torque',
      'Circulate to clean the hole; compare with standpipe pressure and hook load',
      'Consider a drill-off test before resuming normal parameters'
    ]
  },
  PIT_GAIN: {
    title: 'Pit volume gain (kick indicator)',
    group: 'Well control',
    means: 'Active pit volume rose steadily with pumps running at constant rate. This is a classic kick indicator – but also what a mud transfer or addition looks like.',
    causes: [
      'Formation fluid influx (kick)',
      'Un-logged mud transfer or material addition',
      'Fluid returning after a loss (ballooning)',
      'Pit-sensor error'
    ],
    actions: [
      'Verify transfers / additions first – check with the mud engineer',
      'Confirm with flow-out and trip-tank trends',
      'If the gain is unexplained: perform a flow check per well-control procedure',
      'If flowing: shut in and follow the well-control plan – alert the supervisor immediately'
    ]
  },
  PIT_LOSS: {
    title: 'Pit volume loss (lost circulation indicator)',
    group: 'Well control',
    means: 'Active pit volume fell steadily with pumps running at constant rate – mud may be going into the formation or leaking at surface.',
    causes: [
      'Natural / induced fractures or vugs',
      'ECD or mud weight too high for the formation',
      'Surface leak, solids-control losses or transfers',
      'Pit-sensor error'
    ],
    actions: [
      'Rule out transfers and surface losses',
      'Reduce pump rate / ECD; consider pulling above the suspected loss zone',
      'Prepare loss-circulation material per the well program',
      'Keep the hole full and watch for a subsequent gain (ballooning)'
    ]
  },
  ROP_DROP: {
    title: 'Rate-of-penetration collapse',
    group: 'Bit performance',
    means: 'ROP dropped far below its recent drilling baseline although weight on bit is still applied – the bit is no longer cutting effectively.',
    causes: [
      'Bit balling or dull / damaged cutters',
      'Harder formation (lithology change)',
      'Hydraulics or hole cleaning not keeping up',
      'WOB / RPM outside the optimum window'
    ],
    actions: [
      'Run a drill-off test to re-find the WOB / RPM window',
      'Check hydraulics and nozzle size; review mud logs for a formation change',
      'Evaluate cost-per-foot to decide whether a bit trip is justified'
    ]
  },
  EFF_DECLINE: {
    title: 'Drilling-efficiency decline (ROP/WOB)',
    group: 'Bit performance',
    means: 'ROP per unit of weight-on-bit fell to well under its own recent baseline while WOB was kept up and circulation stayed on. Drilling is getting less efficient even though the driller is pushing as before. This is the pattern seen before the E04 bit/motor change.',
    causes: [
      'Plugged bit jets or a failing mud motor (E04: 2 plugged jets, stator rubber)',
      'Bit balling or cutter wear',
      'Harder formation or hole-cleaning limitation',
      'Motor stalling / differential-pressure problem'
    ],
    actions: [
      'Check motor differential pressure and standpipe pressure trend against the same minutes',
      'Do a short drill-off test: if ROP does not respond to WOB, suspect the bit / motor, not the formation',
      'Check cuttings at the shakers and hole-cleaning parameters',
      'Prepare for a bit / motor trip decision (cost per foot) before efficiency collapses further'
    ]
  },
  FAST_PRECURSOR: {
    title: 'Fast precursor: ROP collapse + SPP shift (experimental)',
    group: 'Bit performance',
    means: 'Within seconds, ROP fell below half of its own baseline while standpipe pressure shifted by more than 5 %. In the 5 clean withdrawal episodes of Operation ID153 this pattern appeared 40–70 s before 2 of them. Elsewhere in the well it fires about once per 3 drilling hours, and ~40 % of those alarms were followed by a withdrawal within 3 minutes (about 8 % would be expected by chance). Based on very few events – a watch-level cue, not a diagnosis.',
    causes: [
      'Bit or motor problem developing (plugged jets, stalled motor)',
      'Sudden formation change or hang-up',
      'Pump / hydraulic change affecting both ROP and pressure'
    ],
    actions: [
      'Check ROP, WOB and standpipe pressure over the last 2 minutes',
      'Be ready to pick up off bottom; check motor differential pressure',
      'If it repeats within the hour, treat as a developing bit / motor problem (see ROP/WOB decline)'
    ]
  },
  DATA_QUALITY: {
    title: 'Sensor data-quality issue',
    group: 'Data integrity',
    means: 'A sensor dropped out, produced an impossible spike, or the feed had a gap while the rig was active.',
    causes: [
      'Cable / transmitter fault or calibration drift',
      'Pason / network data gap',
      'Electrical noise'
    ],
    actions: [
      'Inspect the sensor and its connection',
      'Treat other alerts in the same minutes with lower confidence',
      'Do not act on a single channel – confirm with a second indicator'
    ]
  }
};

export const DISCLAIMER =
  'Rule-based advisory. Thresholds are heuristic and were checked against only 6 DDR-confirmed NPT episodes ' +
  '(1 of 6 preceded by an alert), so they are not statistically validated. Use as decision support, not as a diagnosis. ' +
  'Final decisions rest with the driller and company representative.';
