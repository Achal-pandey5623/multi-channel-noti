exports.up = function (knex) {
  return knex.schema
    .createTable('notifications', function (table) {
      table.increments('id');
      table.string('message', 1000).notNullable();
      table.enum('channel', ['email', 'sms']).notNullable();
      table.enum('status', ['pending', 'sent', 'failed']).notNullable();
      table.timestamp('scheduled_time').nullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.timestamp('updated_at').defaultTo(knex.fn.now());
    })
    .createTable('delivery', function (table) {
      table.increments('id');
      table.integer('notification_id').notNullable();
      table.enum('channel', ['email', 'sms']).notNullable();
      table.enum('status', ['delivered', 'failed']).notNullable();
      table.timestamp('delivered_at').nullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.foreign('notification_id').references('notifications.id');
      table.integer('retry_count').defaultTo(0);
    });
};

exports.down = function (knex) {
  return knex.schema.dropTable('delivery').dropTable('notifications');
};

exports.config = { transaction: false };