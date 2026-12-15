// Shared constants: colours, positions and formations.
module.exports = {
  VERSION: '2.4.1',
  COLORS: { gold: 0xf1c40f, red: 0xd4162c, green: 0x2ecc71, grey: 0x95a5a6 },

  // Colours used for message themes (embed side bar + banner gradients)
  THEMES: {
    availability: { embed: 0x1abc9c, a: '#0fa86f', b: '#0a2f5c' },
    lineup:       { embed: 0xd4162c, a: '#ff4d4d', b: '#5c0716' },
    potn:         { embed: 0x9b59b6, a: '#8e44ff', b: '#f1a40f' },
    trials:       { embed: 0x3498db, a: '#1e88e5', b: '#0b1a4a' },
    news:         { embed: 0xe67e22, a: '#ff7a1a', b: '#8b0a1a' },
    guide:        { embed: 0x5865f2, a: '#5865f2', b: '#16193f' },
    profile:      { embed: 0xf1c40f, a: '#f5b800', b: '#b3122b' },
    win:          { embed: 0x2ecc71, a: '#12b886', b: '#0a2f5c' },
    draw:         { embed: 0x95a5a6, a: '#7d8ca3', b: '#1f2633' },
    loss:         { embed: 0xe74c3c, a: '#e03131', b: '#3a0510' },
  },

  POSITIONS: [
    { code: 'GK', label: 'GK – Goalkeeper' },
    { code: 'CB', label: 'CB – Centre Back' },
    { code: 'LB', label: 'LB – Left Back' },
    { code: 'RB', label: 'RB – Right Back' },
    { code: 'CDM', label: 'CDM – Defensive Mid' },
    { code: 'CM', label: 'CM – Central Mid' },
    { code: 'CAM', label: 'CAM – Attacking Mid' },
    { code: 'LM', label: 'LM – Left Mid' },
    { code: 'RM', label: 'RM – Right Mid' },
    { code: 'LW', label: 'LW – Left Wing' },
    { code: 'RW', label: 'RW – Right Wing' },
    { code: 'ST', label: 'ST – Striker' },
  ],

  // x / y are 0-1 positions on the pitch image (y = 0 is the attacking end, GK at the bottom)
  FORMATIONS: {
    '4-2-3-1': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LB', x: 0.14, y: 0.73 }, { code: 'LCB', x: 0.38, y: 0.745 },
      { code: 'RCB', x: 0.62, y: 0.745 }, { code: 'RB', x: 0.86, y: 0.73 },
      { code: 'LDM', x: 0.35, y: 0.575 }, { code: 'RDM', x: 0.65, y: 0.575 },
      { code: 'LAM', x: 0.15, y: 0.38 }, { code: 'CAM', x: 0.5, y: 0.4 }, { code: 'RAM', x: 0.85, y: 0.38 },
      { code: 'ST', x: 0.5, y: 0.14 },
    ],
    '4-3-3': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LB', x: 0.14, y: 0.73 }, { code: 'LCB', x: 0.38, y: 0.745 },
      { code: 'RCB', x: 0.62, y: 0.745 }, { code: 'RB', x: 0.86, y: 0.73 },
      { code: 'CDM', x: 0.5, y: 0.575 }, { code: 'LCM', x: 0.27, y: 0.5 }, { code: 'RCM', x: 0.73, y: 0.5 },
      { code: 'LW', x: 0.15, y: 0.24 }, { code: 'ST', x: 0.5, y: 0.14 }, { code: 'RW', x: 0.85, y: 0.24 },
    ],
    '4-4-2': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LB', x: 0.14, y: 0.73 }, { code: 'LCB', x: 0.38, y: 0.745 },
      { code: 'RCB', x: 0.62, y: 0.745 }, { code: 'RB', x: 0.86, y: 0.73 },
      { code: 'LM', x: 0.12, y: 0.48 }, { code: 'LCM', x: 0.38, y: 0.52 },
      { code: 'RCM', x: 0.62, y: 0.52 }, { code: 'RM', x: 0.88, y: 0.48 },
      { code: 'LST', x: 0.36, y: 0.17 }, { code: 'RST', x: 0.64, y: 0.17 },
    ],
    '3-5-2': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LCB', x: 0.25, y: 0.745 }, { code: 'CB', x: 0.5, y: 0.75 }, { code: 'RCB', x: 0.75, y: 0.745 },
      { code: 'LM', x: 0.1, y: 0.52 }, { code: 'LCM', x: 0.3, y: 0.47 }, { code: 'CDM', x: 0.5, y: 0.575 },
      { code: 'RCM', x: 0.7, y: 0.47 }, { code: 'RM', x: 0.9, y: 0.52 },
      { code: 'LST', x: 0.36, y: 0.17 }, { code: 'RST', x: 0.64, y: 0.17 },
    ],
    '3-4-1-2': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LCB', x: 0.25, y: 0.745 }, { code: 'CCB', x: 0.5, y: 0.75 }, { code: 'RCB', x: 0.75, y: 0.745 },
      { code: 'LDM', x: 0.36, y: 0.575 }, { code: 'RDM', x: 0.64, y: 0.575 },
      { code: 'LM', x: 0.1, y: 0.5 }, { code: 'RM', x: 0.9, y: 0.5 },
      { code: 'CAM', x: 0.5, y: 0.37 },
      { code: 'LS', x: 0.36, y: 0.16 }, { code: 'RS', x: 0.64, y: 0.16 },
    ],
    '4-1-4-1': [
      { code: 'GK', x: 0.5, y: 0.94 },
      { code: 'LB', x: 0.14, y: 0.73 }, { code: 'LCB', x: 0.38, y: 0.745 },
      { code: 'RCB', x: 0.62, y: 0.745 }, { code: 'RB', x: 0.86, y: 0.73 },
      { code: 'CDM', x: 0.5, y: 0.575 },
      { code: 'LM', x: 0.12, y: 0.38 }, { code: 'LCM', x: 0.38, y: 0.4 },
      { code: 'RCM', x: 0.62, y: 0.4 }, { code: 'RM', x: 0.88, y: 0.38 },
      { code: 'ST', x: 0.5, y: 0.14 },
    ],
  },

  SUB_SLOTS: ['SUB1', 'SUB2', 'SUB3', 'SUB4', 'SUB5'],

  // Which saved player positions fit each lineup slot (used to suggest / auto-fill players)
  SLOT_POS: {
    GK: ['GK'], LB: ['LB'], RB: ['RB'],
    LCB: ['CB'], RCB: ['CB'], CB: ['CB'], CCB: ['CB'],
    LDM: ['CDM', 'CM'], RDM: ['CDM', 'CM'], CDM: ['CDM', 'CM'],
    LCM: ['CM', 'CDM', 'CAM'], RCM: ['CM', 'CDM', 'CAM'], CM: ['CM', 'CDM', 'CAM'],
    CAM: ['CAM', 'CM'], LAM: ['LM', 'LW', 'CAM'], RAM: ['RM', 'RW', 'CAM'],
    LM: ['LM', 'LW'], RM: ['RM', 'RW'], LW: ['LW', 'LM'], RW: ['RW', 'RM'],
    ST: ['ST'], LS: ['ST'], RS: ['ST'], LST: ['ST'], RST: ['ST'],
  },
};
