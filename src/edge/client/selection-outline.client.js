function setSelectionOutline(button, selected) {
  button.setAttribute('aria-pressed', String(selected));
  button.classList.toggle('agentic-selection-outline', selected);
}
