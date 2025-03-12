export default (inputDuration: number, format: string = "hh:mm:ss") => {
  function formatTwoDigits(number: number) {
    return number.toString().padStart(2, "0");
  }
  
  function formatDuration(duration: number, alwaysDisplayHours: boolean = false) {
    const hours = Math.floor(duration / 3600);
    const minutes = Math.floor((duration % 3600) / 60);
    const seconds = Math.floor(duration % 60);
  
    if (hours == 0 && !alwaysDisplayHours) {
      return `${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
    }

    return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
  }

  if (format === "hh:mm:ss") {
    return formatDuration(inputDuration);
  }
  if (format === "mm:ss") {
    return formatDuration(inputDuration).split(":")[1];
  }
  return formatDuration(inputDuration);
}
