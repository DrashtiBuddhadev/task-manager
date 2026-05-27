# Backend & Database Architecture Best Practices
### *A Guide for Scalable Design, Live Interviews, and AI-Assisted Coding*

---

## 1. Case Study: Uniqueness, ACID Safety, and the Cost of Omission

During our initial implementation, we implemented duplicate checking inside the Express application logic using a `SELECT` statement before doing an `INSERT`. This is a classic **TOCTOU (Time-of-Check to Time-of-Use)** race condition.

### The Race Condition
```
Request A (Post "Task 1") ────> SELECT tasks ────> Not Found ────> INSERT Task 1
Request B (Post "Task 1") ────> SELECT tasks ────> Not Found ────> INSERT Task 1
```
Because the check and write are not grouped in an atomic operation, both requests read a clean state and both write the duplicate record to the database.

### The Production Risk
In production, this leads to **data corruption**. Duplicate profiles, duplicate payments, or duplicated tasks violate the integrity of your business domain. Resolving this after the fact requires complex data-cleaning scripts, downtime, and user frustration.

### The Solution: Database Constraints
By creating a unique partial index directly on the database:
```sql
CREATE UNIQUE INDEX unique_active_task ON tasks (user_id, title) WHERE (deleted_at IS NULL);
```
And simplifying the API call to a single, atomic operation:
```javascript
try {
  const { rows } = await db.query('INSERT INTO tasks ... RETURNING *');
} catch (e) {
  if (e.code === '23505') return res.status(409).json({ error: 'Task already exists' });
}
```
We delegate safety to the database engine. Postgres enforces ACID compliance at the storage engine level. No concurrent request can ever bypass it.

> [!IMPORTANT]
> **Token & Time Cost**: Omitting constraints early leads to long debugging cycles, custom sanitization code, and manual database cleanups. Designing schema constraints up front is the single most effective way to keep codebase size small and clean.

---

## 2. Backend & DB Coding Standards

### Database & Migrations
1. **Never Modify Applied Migrations**: Once a migration SQL file is committed/deployed, it is immutable. To make changes, write a new script (e.g., `002_add_index.sql`).
2. **Snake Case vs Camel Case**: Keep database schemas strictly `snake_case` (columns, tables, indexes) and handle conversions in your API serializer/ORM if necessary.
3. **Explicit Foreign Key Behaviors**: Always declare actions for deletes (`ON DELETE CASCADE`, `ON DELETE SET NULL`, or `ON DELETE RESTRICT`) to protect relationship integrity.
4. **Timezones**: Always use `TIMESTAMP WITH TIME ZONE` (`TIMESTAMPTZ`) to avoid server/local time offset calculation bugs.

### Mid-Scale Project Complexities (What to plan for)
- **Transactions (`BEGIN/COMMIT`)**: If an API endpoint writes to multiple tables (e.g., creating a task and writing to an audit log), they must run inside a transaction so that if one fails, everything rolls back.
- **Connection Pool Exhaustion**: Always release client connections back to the pool promptly. Never query inside a loop; use bulk operations (e.g., `INSERT INTO ... SELECT`).
- **Query Pagination**: Never return unbounded lists (`SELECT * FROM tasks`). Implement keyset (cursor-based) or offset-based pagination (`LIMIT` / `OFFSET`) from day one.

---

## 3. Validation & Code Quality (Zod & Lints)

A secure, maintainable backend validates input at three distinct boundaries:

```
[ Request ] ──> ( Zod Middleware ) ──> ( Controller/Service ) ──> ( Database Constraints )
```

### Zod (Request Validation)
* **Why**: Validates payload schemas *before* your business logic executes. It filters out malicious properties, casts strings to integers/dates, and enforces enum values.
* **Where**: Implement as a route-level Express middleware:
```javascript
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) return res.status(400).json(result.error.format());
  req.validatedBody = result.data;
  next();
};
```

### Static Analysis (ESLint & Prettier)
* **Why**: Prevents runtime bugs (like unhandled promise rejections, unused imports, or scoping leaks) and guarantees uniform syntax.
* **Where**: Run in your CI/CD pipeline and locally as a pre-commit hook.

---

## 4. Clean Architecture & Scalable Pragmatism

### Layered Separation of Concerns
For mid-to-large projects, split code into distinct domains to avoid bloated controllers:

1. **Transport/HTTP Layer (Routes/Controllers)**: Parses requests, invokes validation, calls the service layer, and formats the HTTP response.
2. **Business Logic Layer (Services)**: Contains the core rules of your application. It is completely database-agnostic.
3. **Data Access Layer (Repositories/Models)**: Handles direct SQL queries, indexing, and connection pools.

### The YAGNI Principle (You Aren't Gonna Need It)
To keep systems lightweight and scalable:
- Do not add speculative "future-proofing" columns or tables (like an `is_active` boolean *and* a `deleted_at` timestamp—pick one).
- Keep tables normalized. Only denormalize performance-critical queries after profiling showing bottlenecks.
- Choose UUIDs (`gen_random_uuid()`) over serial integers for IDs if you plan to partition, scale horizontally, or expose IDs publicly.

---

## 5. Live Interview Guide: Docker, Migrations, & DBeaver

If you are starting from a fresh clone during a coding test tomorrow, follow these sequential steps:

### Step 1: Spin Up Containers
Check if port `5432` is busy on your machine first. If it is, change the ports mapping in `docker-compose.yml` to `"5433:5432"` and change `.env` to `DB_PORT=5433`.
Then launch:
```powershell
docker compose up -d --build
```

### Step 2: Verify Services Are Running
```powershell
docker ps
```
Make sure you see both containers and that the port mappings are correctly showing (e.g. `0.0.0.0:5432->5432/tcp`).

### Step 3: Pipe and Run Migrations
Run the SQL migration script from your host terminal directly into your database container:
```powershell
Get-Content migrations/001_create_tasks.sql | docker exec -i task-manager-db-1 psql -U postgres -d taskdb
```
*(If you changed your DB user/name, swap out `postgres` and `taskdb` to match your `.env` values).*

### Step 4: Connect DBeaver
1. Open DBeaver and click **New Database Connection** -> **PostgreSQL**.
2. Set **Host** = `localhost`.
3. Set **Port** = `5432` (or the mapped host port like `5433`).
4. Set **Database** = `taskdb`.
5. Set **Username** = `postgres`, **Password** = `postgres`.
6. Click **Test Connection** (if prompted to download drivers, click Yes).
7. If DBeaver errors out with an SSL issue, go to the **SSL** tab and uncheck "Use SSL".

---

## 6. Prompting AI Agents (Claude Code) in Live Tests

When pair-programming with Claude Code during your interview, keep these prompting guidelines in mind to work efficiently and preserve resources:

* **Explicitly State Constraints Up Front**:
  * *Example*: *"Write a POST endpoint to create a user. Ensure safety against race conditions using a unique database constraint instead of a SELECT check. Handle the specific PG error code in the catch block."*
* **Request Incremental Work**:
  * Avoid asking for the entire feature set in one prompt. Ask for the database schema first, verify it, then ask for the connection, and then the endpoints.
* **Force Code Verification**:
  * Ask: *"Analyze this SQL script for safety. Are there missing foreign key constraints, indexes on query filters, or timezone-agnostic fields?"*
* **Validate the Running Environment**:
  * If code changes aren't registering, tell the agent: *"I modified the files on the host, but the docker container is running. Write the command to rebuild and restart only the API container."*

---

## 7. Deep-Dive Mindsets: Docker, Concurrency, and Script-Driven Migrations

### A. Master Docker Virtualization: Host vs. Container Ports & Bridge Networks
Docker containers run in isolated namespaces and virtual networks. Understanding how they communicate is key:

1. **Port Publishing (`host_port:container_port`)**:
   * When you define `ports: - "5433:5432"`, you are instructing the Docker daemon to listen on port `5433` on the **host machine** (your OS) and forward all traffic to port `5432` **inside the container**.
   * If a service on the host is already using port `5432` (like a local Postgres service), trying to map `5432:5432` will fail to bind on the host side. The container might still run internally, but external tools (like DBeaver) won't have a port forwarding bridge to talk to it.
2. **Exposed Ports vs. Published Ports**:
   * *Exposed Ports* (e.g., `EXPOSE 3000` or `5432/tcp` in `docker ps`) only declare that a container listens on that port. They are accessible *only* to other containers on the same Docker network.
   * *Published Ports* map them to the host network interface so external traffic can reach them.
3. **Bridge Networks**:
   * Docker Compose creates a default virtual bridge network for your services (e.g., `task-manager_default`).
   * Containers on this network resolve each other by service name (e.g., the `api` container connects to the database using host `db`, NOT `localhost`). `localhost` inside a container refers strictly to that container itself, not the host or other services.

### B. Execute Scripts, Not Queries: Transactional Database Updates
When running database migrations, avoid highlighting individual queries in a GUI editor:

1. **The Danger of Fragmented Execution**:
   * Executing a SQL statement partially (like creating an audit log table before the primary table is built) fails due to missing dependencies and leaves the database schema in a fragmented, unpredictable state.
2. **Transactional Units**:
   * Group all statements of a migration into a single file and execute the whole file. Ideally, wrap migration steps in a transaction block:
     ```sql
     BEGIN;
     -- schema changes here
     COMMIT;
     ```
     This guarantees **atomicity**: either all changes succeed, or the database rolls back to the exact state before execution, preventing corrupted schemas.
3. **Migration Engines**:
   * In mid-scale environments, use migration managers (e.g., Knex Migrations, Prisma Migrate, or db-migrate) which track applied schema changes in a `schema_migrations` metadata table, ensuring consistency across all development and production environments.

### C. Think Concurrently: Designing for the Microsecond
Never design code with the assumption that requests happen one-by-one. 

1. **Concurrency and Time of Check to Time of Use (TOCTOU)**:
   * Application-level check-then-write code (like `SELECT` to see if a task title exists, then `INSERT`) is highly susceptible to race conditions. If two users click "Submit" simultaneously, both select empty results and both insert duplicates.
2. **Atomic DB Solutions**:
   * **Unique Constraints**: Let the database engine enforce uniqueness. If a duplicate is inserted, Postgres raises a unique violation, which the application catches.
   * **ON CONFLICT**: Use SQL clauses like `INSERT INTO ... ON CONFLICT (user_id, title) WHERE (deleted_at IS NULL) DO NOTHING` to handle insert operations atomically in a single statement.
   * **Row Locks (`SELECT ... FOR UPDATE`)**: If you must check and modify a row inside a transaction, lock the row at the database level so concurrent transactions are queued until the lock is released.

---

## 8. SOLID Principles in Backend & DB Architecture

Applying the **SOLID** design principles prevents spaghetti code and ensures your backend remains modular as complexity scales.

### 1. Single Responsibility Principle (SRP)
* *Rule*: A module, class, or function should have only **one reason to change**.
* *Application*: Do not write SQL queries, payload validation, and HTTP response handling in a single router function. Separate them:
  * **Router**: Parses parameters and path mapping.
  * **Validator (Zod)**: Validates input schemas.
  * **Service/Controller**: Handles business logic.
  * **Repository/DB Module**: Executes SQL queries.

### 2. Open/Closed Principle (OCP)
* *Rule*: Code should be **open for extension, but closed for modification**.
* *Application*: Express middlewares are a perfect example. If you want to add Authentication or Logging to an endpoint, you don't modify the existing route handler logic. Instead, you *extend* the route by plugging in an Auth or Logger middleware before it.

### 3. Liskov Substitution Principle (LSP)
* *Rule*: Derived classes/interfaces must be **substitutable for their base types** without breaking the application.
* *Application*: If you define a generic `DatabaseClient` interface, your repository layer should be able to accept either a `PostgresClient` or a `MySQLClient` implementation without modifying any of the query parsing logic.

### 4. Interface Segregation Principle (ISP)
* *Rule*: Clients should not be forced to depend on interfaces they do not use.
* *Application*: If a service only needs to read tasks, it shouldn't import a massive database repository class that has full write/delete/admin privileges. Split repositories or use interfaces like `IReadOnlyTaskRepository` vs. `IWriteOnlyTaskRepository`.

### 5. Dependency Inversion Principle (DIP)
* *Rule*: Depend on **abstractions**, not concretions. High-level modules should not depend on low-level modules.
* *Application*: Instead of hardcoding `const db = require('../db')` inside your route files, inject the database client interface as a dependency (Dependency Injection) into your controllers/services. This allows you to easily inject a Mock DB client during unit testing.

---

## 9. ACID Properties: The Pillars of DB Integrity

Relational databases guarantee reliability via four properties: **ACID**.

### 1. Atomicity ("All or Nothing")
* *What*: Either the entire transaction succeeds, or the database is rolled back to its original state as if nothing happened.
* *Application*: When a user updates a task and writes to the audit log, you must wrap both queries in a transaction:
  ```sql
  BEGIN;
  UPDATE tasks SET status = 'completed' WHERE id = 'some-uuid';
  INSERT INTO task_audit (task_id, action) VALUES ('some-uuid', 'status_update');
  COMMIT;
  ```
  If the `INSERT` fails, you execute `ROLLBACK` so the task status update is also reverted.

### 2. Consistency ("Valid State Transition")
* *What*: A transaction can only transition the database from one valid state to another, maintaining all schema invariants (constraints, data types, foreign keys).
* *Application*: If you have a foreign key `task_id UUID REFERENCES tasks(id) ON DELETE CASCADE`, deleting a task automatically deletes its audit history. If the DB engine blocked the deletion due to violating a constraint, the database state remains consistent.

### 3. Isolation ("Concurrency Control")
* *What*: Concurrent execution of transactions should yield the same database state as if they were run sequentially.
* *Application*: Isolation levels control how transaction changes are visible to others:
  * **Read Committed** (Default): You only read data that has already been committed.
  * **Repeatable Read**: Guarantees that if you query a row twice inside a transaction, the values will be identical.
  * **Serializable**: The strictest level, locking tables/ranges to prevent phantom reads, executing transactions as if they were fully sequential.

### 4. Durability ("Permanent Commit")
* *What*: Once a transaction is committed, the changes are permanent and survive any subsequent system crash or power outage.
* *Application*: Postgres achieves durability by writing transactions to a non-volatile **Write-Ahead Log (WAL)** on the disk before updating the actual database tables.

---

## 10. Object-Relational Mapping (ORM)

An **ORM (Object-Relational Mapper)** acts as a translator between object-oriented code (JavaScript objects) and relational databases (SQL tables). Examples include Sequelize, TypeORM, and Hibernate (or schema-oriented builders like Prisma).

### When to Use an ORM
* **Rapid Prototyping**: Ideal for starting projects with standard CRUD operations where speed-to-market is the priority.
* **Auto Migrations**: Tooling like Prisma automatically syncs your schema models with the database migrations, saving manual script-writing time.
* **Type Safety & Intellisense**: With TypeScript and Prisma, you get compilation errors if you query a column that doesn't exist.

### When NOT to Use an ORM (Use Raw SQL / Query Builders instead)
* **Complex Queries & Reporting**: ORMs generate bloated SQL for deep nested joins or aggregations, often resulting in severe performance degradation (like the **N+1 query problem**).
* **High Throughput / Low Latency**: ORMs add CPU/Memory overhead by "hydrating" raw database rows into complex JavaScript objects. Direct SQL with a pool client is much faster.
* **Bulk Operations**: Inserting 10,000 records one by one in an ORM is extremely slow. Raw SQL bulk inserts (`INSERT INTO ... VALUES (...)`) bypass the object mapping layer entirely.

> [!TIP]
> **The Hybrid Approach**: Use a Query Builder like **Knex.js** (gives you clean JS builder syntax but maps closely to raw SQL) or use an ORM for basic CRUD and write **Raw SQL** on hot paths (highly-frequented database queries).

### Case Study: Our Choice of `pg.Pool` over an ORM
In our Task Manager API, we deliberately chose to use a **PostgreSQL Connection Pool Client** (`pg.Pool`) instead of an ORM like Sequelize or Prisma:

1. **Exact Concurrency Control**: Writing raw SQL allowed us to design the atomic unique constraint check seamlessly. Catching PG error `'23505'` directly is straightforward and performant without dealing with ORM-specific abstraction layers.
2. **Minimal Stack Footprint**: Adding an ORM would have bloated the container build size and increased startup time. For a high-performance microservice, keeping dependencies to a minimum (just `pg` and `express`) is ideal.
3. **Understanding the Connection Pool**:
   * Relational databases have a high overhead for establishing new database connections (DNS, TCP handshakes, SSL negotiation, allocating DB memory).
   * By using `new Pool(...)` in [db.js](file:///c:/Users/buddh/OneDrive/Desktop/company/task-manager/src/db.js), Node-Postgres maintains a cache of pre-opened, active connections.
   * When `db.query()` is called, it checks out an idle client, runs the query, and immediately returns it to the pool. This allows our backend to handle thousands of concurrent requests without overloading the Postgres database engine with connection limits.

