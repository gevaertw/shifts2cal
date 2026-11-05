# purpose
The calender work calender of my wife who is a nurse is repetitive around a multiple weeks schema.  I want an app that reads the schema and creates an iCal file that can be imported in th mac calender app.  She works in shifts so times may vary

# architecture
- Build in node
- Reads an input file with the schema and start date and end date
- creates a single iCal file without using recuring events
- Has at least following info in the cal file
    - Event title
    - Time zone
    - start time
    - end time
    - location

# task
Create the app in node
Create a sample input file

# Rework 1
looking at the input file it needs to be more simple.  
- There are 4 shift types: "Dag", "Vroeg", "Laat" and "Nacht" 
- Each shift type has its start and end time, I only want to enter this once per type
- The "Nacht" (night shift) spans 2 days, so make sure that is possible as well
- The location is always the same, it has to be entered only once in the input file
- Use "Thuis" as the pattern value for a non-working day; do not create a calendar event for it.

