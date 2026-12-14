import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmAnyCase, normaliseEmail, sendToEverySpelling, signInAnyCase } from "./email.ts";

/** A pool that knows one spelling, as a case-sensitive Cognito pool does. */
function pool(registered) {
  const tried = [];
  const attempt = async (username) => {
    tried.push(username);
    if (username !== registered) throw Object.assign(new Error("Incorrect username or password."), { name: "NotAuthorizedException" });
    return "signed in";
  };
  return { tried, attempt };
}

test("capitals and stray spaces are not part of an address", () => {
  assert.equal(normaliseEmail("  Asha.Rao@Example.COM "), "asha.rao@example.com");
});

test("typed with a capital, signed in with the lower-case account", async () => {
  const { tried, attempt } = pool("asha@example.com");
  assert.equal(await signInAnyCase("Asha@example.com", attempt), "signed in");
  assert.deepEqual(tried, ["asha@example.com"]);
});

test("an account registered with capitals is still tried as typed", async () => {
  const { tried, attempt } = pool("Asha@example.com");
  assert.equal(await signInAnyCase(" Asha@example.com ", attempt), "signed in");
  assert.deepEqual(tried, ["asha@example.com", "Asha@example.com"]);
});

test("a wrong password typed in lower case is tried once", async () => {
  const { tried, attempt } = pool("someone-else@example.com");
  await assert.rejects(signInAnyCase("asha@example.com", attempt), /Incorrect/);
  assert.equal(tried.length, 1);
});

test("any other failure is not tried again", async () => {
  let attempts = 0;
  await assert.rejects(
    signInAnyCase("Asha@example.com", async () => {
      attempts += 1;
      throw Object.assign(new Error("Network error"), { name: "NetworkError" });
    }),
    /Network/,
  );
  assert.equal(attempts, 1);
});

/** A reset request never says whether the account exists, so it goes to every spelling. */
test("a code is asked for under both spellings, so an older account still gets one", async () => {
  const sent = [];
  await sendToEverySpelling("Asha@example.com", async (username) => sent.push(username));
  assert.deepEqual(sent, ["asha@example.com", "Asha@example.com"]);
});

test("a code is asked for once when the address was typed in lower case", async () => {
  const sent = [];
  await sendToEverySpelling("asha@example.com", async (username) => sent.push(username));
  assert.deepEqual(sent, ["asha@example.com"]);
});

test("one spelling being unknown does not fail the request, and both failing does", async () => {
  const unknown = () => Object.assign(new Error("no such user"), { name: "UserNotFoundException" });
  await sendToEverySpelling("Asha@example.com", async (username) => {
    if (username === "asha@example.com") throw unknown();
  });
  await assert.rejects(
    sendToEverySpelling("Asha@example.com", async () => {
      throw unknown();
    }),
    /no such user/,
  );
});

test("the emailed code is accepted for the account registered with capitals", async () => {
  const tried = [];
  await confirmAnyCase("Asha@example.com", async (username) => {
    tried.push(username);
    if (username !== "Asha@example.com") throw Object.assign(new Error("bad code"), { name: "CodeMismatchException" });
  });
  assert.deepEqual(tried, ["asha@example.com", "Asha@example.com"]);
});

test("a password the pool refuses is not tried a second time", async () => {
  let attempts = 0;
  await assert.rejects(
    confirmAnyCase("Asha@example.com", async () => {
      attempts += 1;
      throw Object.assign(new Error("too weak"), { name: "InvalidPasswordException" });
    }),
    /too weak/,
  );
  assert.equal(attempts, 1);
});

test("when neither spelling is accepted, the lower-case account's answer is the one shown", async () => {
  await assert.rejects(
    signInAnyCase("Asha@example.com", async (username) => {
      const message = username === "asha@example.com" ? "Password attempts exceeded" : "Incorrect username or password.";
      throw Object.assign(new Error(message), { name: "NotAuthorizedException" });
    }),
    /attempts exceeded/,
  );
});
