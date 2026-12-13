# Restore Instructions for Mithila Makhana Web

Follow these steps to restore and run the application exactly as it was preserved.

## Prerequisites

1. **Node.js (v20.x.x)**: The application requires Node.js version 20 or higher, and npm version 10 or higher.
   - If you use NVM (Node Version Manager), run `nvm use` in this directory to automatically switch to the correct version defined in `.nvmrc`.
   - Alternatively, install the exact Node.js v20 from [nodejs.org](https://nodejs.org).

2. **Supabase Database**: You must have a Supabase project ready to receive the database backup.

## Step 1: Restore Environment Variables

The application needs certain environment variables to connect to your Supabase project.

1. Create a file named `.env.local` in the root of the project (where `package.json` is located).
2. Populate it with the keys from your new Supabase project (or your backup of the old `.env.local`):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

*(Add any other API keys that were present in your original `.env.local` file).*

## Step 2: Restore the Database

1. Locate the `database_backup.sql` file that was exported when the project was archived.
2. Go to your Supabase Dashboard -> **SQL Editor**.
3. Create a new query, paste the entire contents of `database_backup.sql`, and hit **Run**.
4. This will recreate all your tables (like products, users, etc.) and insert the exact data that was preserved.

## Step 3: Install Dependencies

Because we are using `package-lock.json`, running `npm ci` ensures the exact same dependency versions are installed.

1. Open a terminal in the project root folder.
2. Run:
   ```bash
   npm ci
   ```

## Step 4: Build and Start

1. Build the production version of the Next.js app:
   ```bash
   npm run build
   ```
2. Start the production server:
   ```bash
   npm run start
   ```

The application should now be running at `http://localhost:3000`.
