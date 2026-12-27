const previewEditions = [
  ["lucas","Lucas","#b91c1c","Founder","Founder’s Creative Loft","Clear the desk. Start with what matters.","Idea Stack","","slate","Start with what matters.","Start with the one outcome a buyer wants and one way to prove it. Skip the rest for now."],
  ["walt","Walt","#e85325","Company lead","CEO Strategy Study","One decision. One owner. One next step.","Next Move","DECISION LOCKED","desk","Make the next decision clear.","Pick the decision that unblocks the most work, then give it one owner."],
  ["arnold","Arnold","#4f6ef7","Operations and finance","CFO / Ops Workshop","Put the evidence on the table.","Evidence Desk","ALL CLEAR","grid","Check the evidence.","First write down what you can verify. Mark the gaps before acting on the total."],
  ["alan","Alan","#1f7a68","Audio engineer","Sound Studio","Listen first. Change one thing at a time.","Mix Desk","Studio Safe","meters","Listen, then change one thing.","Try one change on a copy, then compare it with the original before doing more."],
  ["carlos","Carlos","#8b5cf6","Sales and marketing","Creative War Room","Find the buyer’s story. Test one idea.","Hook Wall","SHIP IT","pin","Give the buyer a reason to care.","Lead with the buyer’s problem, then test one promise you can actually prove."]
].map(([id, display_name, accent_color, role, room_name, room_subtitle, room_rail, room_badge, room_prop, tagline, partner]) => ({
  id, display_name, accent_color, role, tagline, example_dialogues: [{partner}],
  edition: {room_name, room_subtitle, room_rail, room_badge, room_prop,
    window_title: 'Pocket Bot · ' + display_name, icon_asset: 'figures/' + id + '.png'}
}));

if (!window.pocketBridge.available) {
  const requested = new URLSearchParams(window.location?.search).get('edition');
  window.previewEdition = previewEditions.find(card => card.id === requested) ?? previewEditions[0];
}
