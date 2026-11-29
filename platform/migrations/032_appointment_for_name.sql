-- Booking for someone else: a parent books for a child, a son for his father. Without the health file there are no
-- children's profiles, so the doctor would only see the parent's name. The name of the person who comes is enough.
ALTER TABLE appointments ADD COLUMN for_name text CHECK (char_length(for_name) BETWEEN 2 AND 80);
