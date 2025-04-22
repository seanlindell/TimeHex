import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
  const user = await authorizeRequest(event);
  
  let { date } = getQuery(event) as { date: string };

  if (date == undefined) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid date" }),
    };
  }

  return 'Hello Nitro'
})
