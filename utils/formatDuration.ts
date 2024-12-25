export default (inputDuration: number) => {
  function formatTwoDigits(number: number) {
    return number.toString().padStart(2, "0");
  }
  
  function formatDuration(duration: number) {
    const hours = Math.floor(duration / 3600);
    const minutes = Math.floor((duration % 3600) / 60);
    const seconds = Math.floor(duration % 60);
  
    return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
  }

  return formatDuration(inputDuration);
}
