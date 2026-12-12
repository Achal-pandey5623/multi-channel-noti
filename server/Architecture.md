**[Architecture & State Machine Diagram]**
        1 Client click on the button send-nofication 
            1.**API Service** — Receives the user’s schedule configuration (delivery time, timezone, hashtags). Calculates the cron expression. Adds a repeatable job to the BullMQ queue. Returns a success response immediately.

            2.**Redis** — Stores the job, its schedule, its state (pending/delayed/completed/failed), and any metadata. Survives restarts. Shared between the API and worker.

            3 **.Worker Service** — Runs continuously in the background. Picks up jobs when it’s time to run them. Executes the actual task. Logs results. Handles retries if something goes wrong.
            4 **BullQ**:
              Job added → stored in Redis sorted set (score = run timestamp)

                    ↓

              Every 5 seconds(can be subjective) → BullMQ checks: “any scores ≤ now?”

                      ↓

           Due jobs → moved from “delayed” set → “waiting” queue
                         ↓


        Worker (blocking on Redis) → instantly notified → picks up job → executes

   **[Delivery Guarantees & Crash Recovery]**  
    a For avoiding duplicate we can use idempotent key  , we create a key when initiating a job and when retries happen we check for the key if it already exists we avoid it and also check db status and update it the corresponding status;
    b for this we can use **The Transactional Outbox Pattern** or **Event Sourcing** ,atomic conditional SQL updates necessary for cancel/reschedule safety are necessary to not repeat the work thats already did;

     **[Provider Outages & Production Readiness]**
      a .   We can use BullMQ which execute independently  different services and it does not other services if one goes done . kafka can also be used to overcome this ;
             We can also use 
             1 .**Timezone-Aware Cron Expressions**-
             2  **Separate Services for API and Worker**

    **What structured logs, metrics, or alerts woul** : We can use **kibana** to se the logs and **grafhna**  to monitor metricc like which api has been caleed how many times which api gave error         