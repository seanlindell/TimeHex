<template>
    <div>
        <button @click.prevent="clear" v-if="loggedIn">Logout</button>
        <button v-else>
            <NuxtLink to="/login">Login</NuxtLink>
        </button>

        <div v-if="loggedIn">
            Hello {{ user.name }}!

            <hr />

            <h2>Current Timer</h2>
            <CurrentFlow />

            <hr />

            <h2>Time Activity Today</h2>
            <EntryList />

            <hr />

            <h2>Your Buckets</h2>
            <NuxtLink :to="{ name: 'bucket-id', params: { id: null } }">
                New Bucket
            </NuxtLink>
            <BucketsList />
        </div>
    </div>
</template>

<script setup>
import BucketsList from "~/components/BucketsList.vue";
import EntryList from "~/components/EntryList.vue";
import CurrentFlow from "~/components/CurrentFlow.vue";

const { loggedIn, user, session, fetch, clear } = useUserSession();
</script>

<style lang="scss" scoped></style>
