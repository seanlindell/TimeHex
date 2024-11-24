<template>
    <div>
        <div v-if="loggedIn">

            Hello {{ user.name }}!

        </div>
        <button @click.prevent="clear" v-if="loggedIn">Logout</button>
        <button v-else><NuxtLink to="/login">Login</NuxtLink></button>
    </div>
</template>

<script setup>

const { loggedIn, user, session, fetch, clear } = useUserSession();

</script>

<style lang="scss" scoped></style> 