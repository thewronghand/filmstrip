export function preventFileNavigation(event: DragEvent): void {
  if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
}
