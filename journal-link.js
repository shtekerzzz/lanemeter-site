const journalQuery = new URLSearchParams(location.search);
const editId = journalQuery.get('edit');
if (editId && state.games.some((entry) => entry.id === editId)) matchForm(editId);
else if (journalQuery.get('rating') === '1') editRating();
else if (journalQuery.get('new') === '1') matchForm();
