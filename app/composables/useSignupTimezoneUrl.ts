export function useSignupTimezoneUrl(path: string) {
    const url = ref(path);
    onMounted(() => {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (timezone) url.value = `${path}?timezone=${encodeURIComponent(timezone)}`;
    });
    return url;
}
