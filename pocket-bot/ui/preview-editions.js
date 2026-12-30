const previewEditions = [
  ["carlos","Carlos","#8b5cf6","Creators, founders and brands","Creative War Room","Shape the brand. Test one idea.","Hook Wall","SHIP IT","pin","Give the buyer a reason to care.","Turn creative direction, brand-book facts, decks and trend hooks into one buyer test you can actually prove."],
  ["arnold","Arnold","#4f6ef7","Business ops and money","Ops / Money Workshop","Put the plan and evidence on the table.","Evidence Desk","ALL CLEAR","grid","Make the next decision clear.","Turn roadmaps, weekly agendas, team and vendor briefs, executive packs and the numbers into one owner, one next step and one check."],
  ["alan","Alan","#1f7a68","Sound Engineer","Sound Studio","Listen first. Change one thing at a time.","Mix Desk","Studio Safe","meters","Listen first. Make one sound decision at a time.","Prepare DAW sessions, stems, sonic identity and release kits while protecting the original files."]
].map(([id, display_name, accent_color, role, room_name, room_subtitle, room_rail, room_badge, room_prop, tagline, partner]) => ({
  id, display_name, accent_color, role, tagline, example_dialogues: [{partner}],
  edition: {room_name, room_subtitle, room_rail, room_badge, room_prop,
    window_title: 'Pocket Bot · ' + display_name, icon_asset: 'figures/' + id + '.png'}
}));

if (!window.pocketBridge.available) {
  const legacyEditions = {lucas: 'carlos', walt: 'arnold'};
  const requested = new URLSearchParams(window.location?.search).get('edition');
  const edition = legacyEditions[requested] || requested;
  window.previewEdition = previewEditions.find(card => card.id === edition) ?? previewEditions[0];
}
